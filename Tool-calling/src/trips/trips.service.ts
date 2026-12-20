import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  calendarDate,
  Decimal,
  formatMoney,
  localCalendarDate,
  normalizeCoordinate,
  normalizeCountryCode,
  normalizeCurrency,
  normalizeTimezone,
  normalizeText,
  parseCalendarDate,
  parsePositiveMoney,
} from '../common/domain/domain-values';
import {
  isUniqueConstraintError,
  operationKey,
  requestHash,
  verifyRetry,
} from '../common/idempotency';
import { cursorPage } from '../common/pagination';
import { ExpenseCategory, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTripDto } from './dto/create-trip.dto';
import { QueryTripDto } from './dto/query-trip.dto';
import { TripListResponseDto, TripResponseDto } from './dto/trip-response.dto';
import { TripSummaryResponseDto } from './dto/trip-summary-response.dto';
import { tripStatus, TripStatus } from './trip-status';

const tripSelect = {
  id: true,
  name: true,
  city: true,
  countryCode: true,
  latitude: true,
  longitude: true,
  timezone: true,
  startDate: true,
  endDate: true,
  budgetAmount: true,
  budgetCurrency: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TripSelect;

const tripRetrySelect = {
  ...tripSelect,
  requestHash: true,
} satisfies Prisma.TripSelect;
type TripRecord = Prisma.TripGetPayload<{ select: typeof tripSelect }>;

export function normalizeTripInput(dto: CreateTripDto) {
  const startDate = parseCalendarDate(dto.startDate, 'startDate');
  const endDate = parseCalendarDate(dto.endDate, 'endDate');
  if (startDate > endDate) {
    throw new BadRequestException('End date must be on or after start date');
  }
  const budgetCurrency = normalizeCurrency(dto.budgetCurrency);
  const normalized = {
    name: normalizeText(dto.name, 120, 'name'),
    city: normalizeText(dto.city, 160, 'city'),
    countryCode: normalizeCountryCode(dto.countryCode),
    latitude: normalizeCoordinate(dto.latitude, 90),
    longitude: normalizeCoordinate(dto.longitude, 180),
    timezone: normalizeTimezone(dto.timezone),
    startDate: calendarDate(startDate),
    endDate: calendarDate(endDate),
    budgetAmount: formatMoney(
      parsePositiveMoney(dto.budgetAmount, budgetCurrency),
      budgetCurrency,
    ),
    budgetCurrency,
  };
  return { normalized, startDate, endDate };
}

@Injectable()
export class TripsService {
  constructor(private readonly prisma: PrismaService) {}

  async createTrip(
    userId: string,
    dto: CreateTripDto,
    idempotencyKey: unknown,
  ): Promise<TripResponseDto> {
    const key = operationKey(idempotencyKey);
    const { normalized, startDate, endDate } = normalizeTripInput(dto);

    const hash = requestHash(normalized);
    const findRetry = () =>
      this.prisma.trip.findUnique({
        where: { userId_idempotencyKey: { userId, idempotencyKey: key } },
        select: tripRetrySelect,
      });

    const existing = await findRetry();
    if (existing) return this.toResponse(verifyRetry(existing, hash));

    try {
      const created = await this.prisma.trip.create({
        data: {
          ...normalized,
          startDate,
          endDate,
          userId,
          idempotencyKey: key,
          requestHash: hash,
        },
        select: tripSelect,
      });
      return this.toResponse(created);
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
      const winner = await findRetry();
      if (!winner) throw error;
      return this.toResponse(verifyRetry(winner, hash));
    }
  }

  async listTrips(
    userId: string,
    query: QueryTripDto,
  ): Promise<TripListResponseDto> {
    const now = new Date();
    const limit = query.limit ?? 20;
    const filters: Prisma.TripWhereInput[] = [];
    const status = query.status;
    if (status) {
      const timezones = await this.prisma.trip.groupBy({
        by: ['timezone'],
        where: { userId },
      });
      filters.push({
        OR: timezones.map(({ timezone }) => {
          const today = localCalendarDate(now, timezone);
          switch (status) {
            case TripStatus.UPCOMING:
              return { timezone, startDate: { gt: today } };
            case TripStatus.ACTIVE:
              return {
                timezone,
                startDate: { lte: today },
                endDate: { gte: today },
              };
            case TripStatus.COMPLETED:
              return { timezone, endDate: { lt: today } };
          }
        }),
      });
    }

    if (query.cursor) {
      const anchor = await this.prisma.trip.findFirst({
        where: { id: query.cursor, userId },
        select: { createdAt: true, id: true },
      });
      if (!anchor) throw new NotFoundException('Trip cursor was not found');
      filters.push({
        OR: [
          { createdAt: { lt: anchor.createdAt } },
          { createdAt: anchor.createdAt, id: { lt: anchor.id } },
        ],
      });
    }

    const rows = await this.prisma.trip.findMany({
      where: { userId, AND: filters },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: tripSelect,
    });
    const page = cursorPage(rows, limit);
    return {
      items: page.items.map((trip) => this.toResponse(trip, now)),
      nextCursor: page.nextCursor,
    };
  }

  async getTrip(userId: string, tripId: string): Promise<TripResponseDto> {
    return this.toResponse(await this.findOwnedTrip(userId, tripId));
  }

  async getTripSummary(
    userId: string,
    tripId: string,
  ): Promise<TripSummaryResponseDto> {
    const trip = await this.findOwnedTrip(userId, tripId);
    const groups = await this.prisma.expense.groupBy({
      by: ['expenseDate', 'category'],
      where: { tripId, trip: { userId } },
      _sum: { convertedAmount: true },
    });

    const daily = new Map<string, Prisma.Decimal>();
    const categories = new Map<ExpenseCategory, Prisma.Decimal>();
    let total = new Decimal(0);
    for (const group of groups) {
      const amount = new Decimal(group._sum.convertedAmount ?? 0);
      const date = calendarDate(group.expenseDate);
      daily.set(date, (daily.get(date) ?? new Decimal(0)).plus(amount));
      categories.set(
        group.category,
        (categories.get(group.category) ?? new Decimal(0)).plus(amount),
      );
      total = total.plus(amount);
    }

    const currency = trip.budgetCurrency;
    return {
      tripId: trip.id,
      budgetCurrency: currency,
      budgetAmount: formatMoney(trip.budgetAmount, currency),
      totalSpent: formatMoney(total, currency),
      remainingBudget: formatMoney(
        new Decimal(trip.budgetAmount).minus(total),
        currency,
      ),
      dailyTotals: [...daily.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, amount]) => ({
          date,
          amount: formatMoney(amount, currency),
        })),
      categoryTotals: [...categories.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([category, amount]) => ({
          category,
          amount: formatMoney(amount, currency),
        })),
    };
  }

  private async findOwnedTrip(
    userId: string,
    tripId: string,
  ): Promise<TripRecord> {
    const trip = await this.prisma.trip.findFirst({
      where: { id: tripId, userId },
      select: tripSelect,
    });
    if (!trip) throw new NotFoundException('Trip was not found');
    return trip;
  }

  private toResponse(trip: TripRecord, now = new Date()): TripResponseDto {
    return {
      id: trip.id,
      name: trip.name,
      city: trip.city,
      countryCode: trip.countryCode,
      latitude: trip.latitude.toNumber(),
      longitude: trip.longitude.toNumber(),
      timezone: trip.timezone,
      startDate: calendarDate(trip.startDate),
      endDate: calendarDate(trip.endDate),
      budgetAmount: formatMoney(trip.budgetAmount, trip.budgetCurrency),
      budgetCurrency: trip.budgetCurrency,
      status: tripStatus(trip, now),
      createdAt: trip.createdAt,
      updatedAt: trip.updatedAt,
    };
  }
}
