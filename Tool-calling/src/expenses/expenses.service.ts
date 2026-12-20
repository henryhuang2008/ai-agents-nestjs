import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  calendarDate,
  convertMoney,
  formatMoney,
  localCalendarDate,
  normalizeCurrency,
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
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { ExpenseCategory, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SourceMetadata } from '../public-api/public-api.contracts';
import { TripsService } from '../trips/trips.service';
import { CreateExpenseDto } from './dto/create-expense.dto';
import {
  ExpenseListResponseDto,
  ExpenseResponseDto,
} from './dto/expense-response.dto';
import { QueryExpenseDto } from './dto/query-expense.dto';

const expenseSelect = {
  id: true,
  tripId: true,
  category: true,
  description: true,
  amount: true,
  currency: true,
  expenseDate: true,
  convertedAmount: true,
  convertedCurrency: true,
  fxRate: true,
  fxRateDate: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ExpenseSelect;
const expenseRetrySelect = {
  ...expenseSelect,
  requestHash: true,
} satisfies Prisma.ExpenseSelect;
type ExpenseRecord = Prisma.ExpenseGetPayload<{ select: typeof expenseSelect }>;

export function normalizeExpenseInput(dto: CreateExpenseDto) {
  const expenseDate = parseCalendarDate(dto.expenseDate, 'expenseDate');
  if (!Object.values(ExpenseCategory).includes(dto.category)) {
    throw new BadRequestException('Invalid expense category');
  }
  const currency = normalizeCurrency(dto.currency);
  const amount = parsePositiveMoney(dto.amount, currency);
  const normalized = {
    category: dto.category,
    description: normalizeText(dto.description, 500, 'description'),
    amount: formatMoney(amount, currency),
    currency,
    expenseDate: calendarDate(expenseDate),
  };
  return { normalized, expenseDate, amount, currency };
}

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tripsService: TripsService,
    private readonly exchangeRatesService: ExchangeRatesService,
  ) {}

  async createExpense(
    userId: string,
    tripId: string,
    dto: CreateExpenseDto,
    idempotencyKey: unknown,
  ): Promise<ExpenseResponseDto> {
    const result = await this.createExpenseWithSource(
      userId,
      tripId,
      dto,
      idempotencyKey,
    );
    return result.expense;
  }

  async createExpenseWithSource(
    userId: string,
    tripId: string,
    dto: CreateExpenseDto,
    idempotencyKey: unknown,
  ): Promise<{ expense: ExpenseResponseDto; source?: SourceMetadata }> {
    const key = operationKey(idempotencyKey);
    const trip = await this.tripsService.getTrip(userId, tripId);
    const { normalized, expenseDate, currency, amount } =
      normalizeExpenseInput(dto);
    if (expenseDate > localCalendarDate(new Date(), trip.timezone)) {
      throw new BadRequestException('Expense date cannot be in the future');
    }

    const hash = requestHash(normalized);
    const findRetry = () =>
      this.prisma.expense.findFirst({
        where: { tripId, idempotencyKey: key, trip: { userId } },
        select: expenseRetrySelect,
      });

    const existing = await findRetry();
    if (existing)
      return { expense: this.toResponse(verifyRetry(existing, hash)) };

    const convertedCurrency = trip.budgetCurrency;
    let referenceRate = '1';
    let fxRateDate = expenseDate;
    let source: SourceMetadata = {
      provider: 'Local calculation',
      url: null,
      retrievedAt: new Date().toISOString(),
    };
    if (currency !== convertedCurrency) {
      const rate = await this.exchangeRatesService.getRate({
        base: currency,
        quote: convertedCurrency,
        date: normalized.expenseDate,
      });
      if (rate.base !== currency || rate.quote !== convertedCurrency) {
        throw new BadGatewayException(
          'Reference exchange rate has an inconsistent currency pair',
        );
      }
      fxRateDate = parseCalendarDate(rate.effectiveDate, 'fxRateDate');
      if (fxRateDate > expenseDate)
        throw new BadGatewayException('Invalid effective exchange-rate date');
      referenceRate = rate.rate;
      source = rate.source;
    }

    const conversion = convertMoney(amount, referenceRate, convertedCurrency);
    try {
      const created = await this.prisma.expense.create({
        data: {
          ...normalized,
          expenseDate,
          trip: { connect: { id: tripId, userId } },
          convertedAmount: conversion.amount,
          convertedCurrency,
          fxRate: conversion.rate,
          fxRateDate,
          idempotencyKey: key,
          requestHash: hash,
        },
        select: expenseSelect,
      });
      return { expense: this.toResponse(created), source };
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
      const winner = await findRetry();
      if (!winner) throw error;
      return { expense: this.toResponse(verifyRetry(winner, hash)) };
    }
  }

  async listExpenses(
    userId: string,
    tripId: string,
    query: QueryExpenseDto,
  ): Promise<ExpenseListResponseDto> {
    await this.tripsService.getTrip(userId, tripId);
    const limit = query.limit ?? 20;
    const startDate = query.startDate
      ? parseCalendarDate(query.startDate, 'startDate')
      : undefined;
    const endDate = query.endDate
      ? parseCalendarDate(query.endDate, 'endDate')
      : undefined;
    if (startDate && endDate && startDate > endDate)
      throw new BadRequestException('End date must be on or after start date');

    const filters: Prisma.ExpenseWhereInput[] = [];
    if (query.category) filters.push({ category: query.category });
    if (startDate || endDate)
      filters.push({ expenseDate: { gte: startDate, lte: endDate } });
    if (query.cursor) {
      const anchor = await this.prisma.expense.findFirst({
        where: { id: query.cursor, tripId, trip: { userId } },
        select: { id: true, expenseDate: true },
      });
      if (!anchor) throw new NotFoundException('Expense cursor was not found');
      filters.push({
        OR: [
          { expenseDate: { lt: anchor.expenseDate } },
          { expenseDate: anchor.expenseDate, id: { lt: anchor.id } },
        ],
      });
    }

    const rows = await this.prisma.expense.findMany({
      where: { tripId, trip: { userId }, AND: filters },
      orderBy: [{ expenseDate: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: expenseSelect,
    });
    const page = cursorPage(rows, limit);
    return {
      items: page.items.map((expense) => this.toResponse(expense)),
      nextCursor: page.nextCursor,
    };
  }

  private toResponse(expense: ExpenseRecord): ExpenseResponseDto {
    return {
      id: expense.id,
      tripId: expense.tripId,
      category: expense.category,
      description: expense.description,
      amount: formatMoney(expense.amount, expense.currency),
      currency: expense.currency,
      expenseDate: calendarDate(expense.expenseDate),
      convertedAmount: formatMoney(
        expense.convertedAmount,
        expense.convertedCurrency,
      ),
      convertedCurrency: expense.convertedCurrency,
      fxRate: expense.fxRate.toFixed(),
      fxRateDate: calendarDate(expense.fxRateDate),
      createdAt: expense.createdAt,
      updatedAt: expense.updatedAt,
    };
  }
}
