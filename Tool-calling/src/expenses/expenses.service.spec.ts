import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { ExpenseCategory, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TripResponseDto } from '../trips/dto/trip-response.dto';
import { TripStatus } from '../trips/trip-status';
import { TripsService } from '../trips/trips.service';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { ExpensesService } from './expenses.service';

describe('ExpensesService', () => {
  const owner = '8a05e466-e695-4ca6-afb2-48c47e045fdb';
  const tripId = '12db95f7-1b36-4bc1-aeab-a07931d33fd1';
  const expenseId = '7a05e466-e695-4ca6-afb2-48c47e045fdb';
  const date = (value: string) => new Date(`${value}T00:00:00Z`);
  const trip: TripResponseDto = {
    id: tripId,
    name: 'Tokyo',
    city: 'Tokyo',
    countryCode: 'JP',
    latitude: 35.68,
    longitude: 139.69,
    timezone: 'Asia/Tokyo',
    startDate: '2024-01-01',
    endDate: '2024-01-10',
    budgetAmount: '1500.00',
    budgetCurrency: 'USD',
    status: TripStatus.COMPLETED,
    createdAt: date('2024-01-01'),
    updatedAt: date('2024-01-01'),
  };
  const dto: CreateExpenseDto = {
    category: ExpenseCategory.FOOD,
    description: 'Dinner',
    amount: '12000',
    currency: 'JPY',
    expenseDate: '2024-01-06',
  };
  const row = {
    id: expenseId,
    tripId,
    category: ExpenseCategory.FOOD,
    description: 'Dinner',
    amount: new Prisma.Decimal('12000'),
    currency: 'JPY',
    expenseDate: date('2024-01-06'),
    convertedAmount: new Prisma.Decimal('82.65'),
    convertedCurrency: 'USD',
    fxRate: new Prisma.Decimal('0.0068872'),
    fxRateDate: date('2024-01-05'),
    createdAt: date('2024-01-06'),
    updatedAt: date('2024-01-06'),
  };
  const getTrip = jest.fn<TripsService['getTrip']>();
  const getRate = jest.fn<ExchangeRatesService['getRate']>();
  const create =
    jest.fn<(args: { data: { requestHash: string } }) => Promise<typeof row>>();
  const findFirst =
    jest.fn<
      (args: unknown) => Promise<(typeof row & { requestHash: string }) | null>
    >();
  const findMany = jest.fn<(args: unknown) => Promise<(typeof row)[]>>();
  let moduleRef: TestingModule;
  let service: ExpensesService;

  beforeEach(async () => {
    getTrip.mockReset().mockResolvedValue(trip);
    getRate.mockReset().mockResolvedValue({
      base: 'JPY',
      quote: 'USD',
      rate: '0.0068872',
      requestedDate: '2024-01-06',
      effectiveDate: '2024-01-05',
      source: {
        provider: 'Frankfurter',
        url: 'https://api.frankfurter.dev/v1/2024-01-06',
        retrievedAt: '2026-12-19T00:00:00Z',
      },
    });
    create.mockReset().mockResolvedValue(row);
    findFirst.mockReset().mockResolvedValue(null);
    findMany.mockReset().mockResolvedValue([]);
    moduleRef = await Test.createTestingModule({
      providers: [
        ExpensesService,
        {
          provide: PrismaService,
          useValue: { expense: { create, findFirst, findMany } },
        },
        { provide: TripsService, useValue: { getTrip } },
        { provide: ExchangeRatesService, useValue: { getRate } },
      ],
    }).compile();
    service = moduleRef.get(ExpensesService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('records the rounded historical conversion and effective date through an owned trip relation', async () => {
    const result = await service.createExpense(
      owner,
      tripId,
      dto,
      'expense-key',
    );
    expect(result).toMatchObject({
      amount: '12000',
      currency: 'JPY',
      convertedAmount: '82.65',
      convertedCurrency: 'USD',
      fxRate: '0.0068872',
      fxRateDate: '2024-01-05',
    });
    expect(getTrip).toHaveBeenCalledWith(owner, tripId);
    expect(getRate).toHaveBeenCalledWith({
      base: 'JPY',
      quote: 'USD',
      date: '2024-01-06',
    });
    expect(create.mock.calls[0][0].data).toMatchObject({
      trip: { connect: { id: tripId, userId: owner } },
      convertedAmount: '82.65',
      fxRate: '0.0068872',
      fxRateDate: date('2024-01-05'),
    });
  });

  it('uses rate one without a provider call for same-currency spending', async () => {
    create.mockResolvedValue({
      ...row,
      amount: new Prisma.Decimal('12.34'),
      currency: 'USD',
      convertedAmount: new Prisma.Decimal('12.34'),
      fxRate: new Prisma.Decimal('1'),
      fxRateDate: date('2024-01-06'),
    });
    const result = await service.createExpense(
      owner,
      tripId,
      { ...dto, currency: 'USD', amount: '12.34' },
      'local',
    );
    expect(result).toMatchObject({
      convertedAmount: '12.34',
      fxRate: '1',
      fxRateDate: '2024-01-06',
    });
    expect(getRate).not.toHaveBeenCalled();
  });

  it('returns existing results on retries and rejects conflicting inputs before FX lookup', async () => {
    const first = await service.createExpense(owner, tripId, dto, 'key');
    const hash = create.mock.calls[0][0].data.requestHash;
    findFirst.mockResolvedValue({ ...row, requestHash: hash });
    await expect(
      service.createExpense(
        owner,
        tripId,
        { ...dto, amount: '12000.0' },
        'key',
      ),
    ).resolves.toEqual(first);
    await expect(
      service.createExpense(owner, tripId, { ...dto, amount: '12001' }, 'key'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(getRate).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('returns the winning record if concurrent writes produce a unique conflict', async () => {
    const first = await service.createExpense(owner, tripId, dto, 'key');
    const hash = create.mock.calls[0][0].data.requestHash;
    findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...row, requestHash: hash });
    create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
    );
    await expect(
      service.createExpense(owner, tripId, dto, 'key'),
    ).resolves.toEqual(first);
  });

  it('avoids FX calls and inserts when trip ownership fails', async () => {
    getTrip.mockRejectedValue(new NotFoundException());
    await expect(
      service.createExpense(owner, tripId, dto, 'key'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(getRate).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('does not insert incomplete expenses when the FX provider fails', async () => {
    getRate.mockRejectedValue(new ServiceUnavailableException());
    await expect(
      service.createExpense(owner, tripId, dto, 'key'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(create).not.toHaveBeenCalled();
  });

  it('uses owned nested queries, category/date filters and a verified cursor', async () => {
    findFirst.mockResolvedValue({ ...row, requestHash: 'unused' });
    findMany.mockResolvedValue([row]);
    const result = await service.listExpenses(owner, tripId, {
      category: ExpenseCategory.FOOD,
      startDate: '2024-01-01',
      endDate: '2024-01-10',
      cursor: expenseId,
      limit: 2,
    });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: expenseId, tripId, trip: { userId: owner } },
      }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tripId,
          trip: { userId: owner },
          AND: [
            { category: ExpenseCategory.FOOD },
            {
              expenseDate: { gte: date('2024-01-01'), lte: date('2024-01-10') },
            },
            {
              OR: [
                { expenseDate: { lt: row.expenseDate } },
                { expenseDate: row.expenseDate, id: { lt: expenseId } },
              ],
            },
          ],
        },
        take: 3,
      }),
    );
    expect(result).toMatchObject({
      items: [{ id: expenseId }],
      nextCursor: null,
    });
  });
});
