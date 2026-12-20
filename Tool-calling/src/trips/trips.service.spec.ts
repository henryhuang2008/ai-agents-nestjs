import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { ExpenseCategory, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTripDto } from './dto/create-trip.dto';
import { TripStatus } from './trip-status';
import { TripsService } from './trips.service';

describe('TripsService', () => {
  const owner = '8a05e466-e695-4ca6-afb2-48c47e045fdb';
  const tripId = '12db95f7-1b36-4bc1-aeab-a07931d33fd1';
  const date = (value: string) => new Date(`${value}T00:00:00Z`);
  const dto: CreateTripDto = {
    name: ' Tokyo ',
    city: 'Tokyo',
    countryCode: 'jp',
    latitude: 35.6895,
    longitude: 139.69171,
    timezone: 'Asia/Tokyo',
    startDate: '2026-12-20',
    endDate: '2026-12-25',
    budgetAmount: '1500.00',
    budgetCurrency: 'usd',
  };
  const row = {
    id: tripId,
    name: 'Tokyo',
    city: 'Tokyo',
    countryCode: 'JP',
    latitude: new Prisma.Decimal('35.6895'),
    longitude: new Prisma.Decimal('139.69171'),
    timezone: 'Asia/Tokyo',
    startDate: date('2026-12-20'),
    endDate: date('2026-12-25'),
    budgetAmount: new Prisma.Decimal('1500'),
    budgetCurrency: 'USD',
    createdAt: date('2026-12-19'),
    updatedAt: date('2026-12-19'),
  };
  const create =
    jest.fn<(args: { data: { requestHash: string } }) => Promise<typeof row>>();
  const findUnique =
    jest.fn<
      (args: unknown) => Promise<(typeof row & { requestHash: string }) | null>
    >();
  const findFirst = jest.fn<(args: unknown) => Promise<typeof row | null>>();
  const findMany = jest.fn<(args: unknown) => Promise<(typeof row)[]>>();
  const tripGroupBy =
    jest.fn<(args: unknown) => Promise<{ timezone: string }[]>>();
  const expenseGroupBy = jest.fn<
    (args: unknown) => Promise<
      {
        expenseDate: Date;
        category: ExpenseCategory;
        _sum: { convertedAmount: Prisma.Decimal };
      }[]
    >
  >();
  let moduleRef: TestingModule;
  let service: TripsService;

  beforeEach(async () => {
    jest.useFakeTimers({ now: new Date('2026-12-19T23:30:00Z') });
    create.mockReset().mockResolvedValue(row);
    findUnique.mockReset().mockResolvedValue(null);
    findFirst.mockReset().mockResolvedValue(row);
    findMany.mockReset().mockResolvedValue([]);
    tripGroupBy.mockReset().mockResolvedValue([]);
    expenseGroupBy.mockReset().mockResolvedValue([]);
    moduleRef = await Test.createTestingModule({
      providers: [
        TripsService,
        {
          provide: PrismaService,
          useValue: {
            trip: {
              create,
              findUnique,
              findFirst,
              findMany,
              groupBy: tripGroupBy,
            },
            expense: { groupBy: expenseGroupBy },
          },
        },
      ],
    }).compile();
    service = moduleRef.get(TripsService);
  });

  afterEach(async () => {
    await moduleRef.close();
    jest.useRealTimers();
  });

  it('normalizes creation data, persists ownership and returns identical retries', async () => {
    const first = await service.createTrip(owner, dto, 'trip-key');
    expect(first).toMatchObject({
      id: tripId,
      name: 'Tokyo',
      budgetAmount: '1500.00',
      budgetCurrency: 'USD',
      status: TripStatus.ACTIVE,
    });
    expect(first).not.toHaveProperty('requestHash');
    expect(create.mock.calls[0][0].data).toMatchObject({
      userId: owner,
      countryCode: 'JP',
      budgetCurrency: 'USD',
      idempotencyKey: 'trip-key',
    });

    const hash = create.mock.calls[0][0].data.requestHash;
    findUnique.mockResolvedValue({ ...row, requestHash: hash });
    await expect(
      service.createTrip(owner, { ...dto, budgetAmount: '1500' }, 'trip-key'),
    ).resolves.toEqual(first);
    await expect(
      service.createTrip(owner, { ...dto, name: 'Different trip' }, 'trip-key'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('returns the concurrently winning trip after a unique-key conflict', async () => {
    const first = await service.createTrip(owner, dto, 'key');
    const hash = create.mock.calls[0][0].data.requestHash;
    findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...row, requestHash: hash });
    create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
    );
    await expect(service.createTrip(owner, dto, 'key')).resolves.toEqual(first);
  });

  it('queries an owned trip and hides other owners’ resources', async () => {
    findFirst.mockResolvedValue(null);
    await expect(service.getTrip(owner, tripId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: tripId, userId: owner } }),
    );
  });

  it('filters by destination-local status and uses keyset pagination', async () => {
    tripGroupBy.mockResolvedValue([
      { timezone: 'Asia/Tokyo' },
      { timezone: 'America/Los_Angeles' },
    ]);
    findMany.mockResolvedValue([
      row,
      { ...row, id: '7a05e466-e695-4ca6-afb2-48c47e045fdb' },
    ]);
    const page = await service.listTrips(owner, {
      status: TripStatus.UPCOMING,
      limit: 1,
      cursor: tripId,
    });
    expect(tripGroupBy).toHaveBeenCalledWith({
      by: ['timezone'],
      where: { userId: owner },
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: owner,
          AND: [
            {
              OR: [
                {
                  timezone: 'Asia/Tokyo',
                  startDate: { gt: date('2026-12-20') },
                },
                {
                  timezone: 'America/Los_Angeles',
                  startDate: { gt: date('2026-12-19') },
                },
              ],
            },
            {
              OR: [
                { createdAt: { lt: row.createdAt } },
                { createdAt: row.createdAt, id: { lt: tripId } },
              ],
            },
          ],
        },
        take: 2,
      }),
    );
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBe(tripId);
  });

  it('calculates daily and category totals and supports an overspent budget', async () => {
    expenseGroupBy.mockResolvedValue([
      {
        expenseDate: date('2026-12-19'),
        category: ExpenseCategory.FOOD,
        _sum: { convertedAmount: new Prisma.Decimal('78.10') },
      },
      {
        expenseDate: date('2026-12-19'),
        category: ExpenseCategory.TRANSPORT,
        _sum: { convertedAmount: new Prisma.Decimal('20.20') },
      },
      {
        expenseDate: date('2026-12-20'),
        category: ExpenseCategory.FOOD,
        _sum: { convertedAmount: new Prisma.Decimal('1500') },
      },
    ]);
    const result = await service.getTripSummary(owner, tripId);
    expect(expenseGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tripId, trip: { userId: owner } } }),
    );
    expect(result).toMatchObject({
      totalSpent: '1598.30',
      remainingBudget: '-98.30',
      dailyTotals: [
        { date: '2026-12-19', amount: '98.30' },
        { date: '2026-12-20', amount: '1500.00' },
      ],
      categoryTotals: [
        { category: 'FOOD', amount: '1578.10' },
        { category: 'TRANSPORT', amount: '20.20' },
      ],
    });
  });

  it('returns a zero-spending summary and rejects an unowned trip before aggregation', async () => {
    await expect(service.getTripSummary(owner, tripId)).resolves.toMatchObject({
      totalSpent: '0.00',
      remainingBudget: '1500.00',
      dailyTotals: [],
      categoryTotals: [],
    });
    expenseGroupBy.mockClear();
    findFirst.mockResolvedValue(null);
    await expect(service.getTripSummary(owner, tripId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(expenseGroupBy).not.toHaveBeenCalled();
  });
});
