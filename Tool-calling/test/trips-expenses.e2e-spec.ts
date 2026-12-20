import { INestApplication, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NodeAdapter } from '@nestjs/platform-node';
import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/app.setup';
import { ExchangeRatesService } from '../src/exchange-rates/exchange-rates.service';
import { ExpenseCategory } from '@generated-prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { TripResponseDto } from '../src/trips/dto/trip-response.dto';
import { ExpenseResponseDto } from '../src/expenses/dto/expense-response.dto';
import { CreateExpenseDto } from '../src/expenses/dto/create-expense.dto';

const describeWithDatabase = process.env.TEST_DATABASE_URL
  ? describe
  : describe.skip;

describeWithDatabase('Trip and expense domain APIs (PostgreSQL e2e)', () => {
  jest.setTimeout(60000);
  let app: INestApplication;
  let prisma: PrismaService;
  let ownerToken: string;
  let otherToken: string;
  let ownerId: string;
  const emails = [
    `stage5-${randomUUID()}@example.invalid`,
    `stage5-${randomUUID()}@example.invalid`,
  ];
  const password = 'isolated-stage5-test-password';
  const getRate = jest.fn<ExchangeRatesService['getRate']>();
  const tripInput = {
    name: 'Test Tokyo',
    city: 'Tokyo',
    countryCode: 'JP',
    latitude: 35.6895,
    longitude: 139.69171,
    timezone: 'Asia/Tokyo',
    startDate: '2099-04-15',
    endDate: '2099-04-20',
    budgetAmount: '1500.00',
    budgetCurrency: 'USD',
  };
  const expenseInput: CreateExpenseDto = {
    category: ExpenseCategory.FOOD,
    description: 'Dinner',
    amount: '12000',
    currency: 'JPY',
    expenseDate: '2024-01-06',
  };

  function client() {
    return request(app.getHttpServer() as Parameters<typeof request>[0]);
  }

  function bearer(token: string) {
    return `Bearer ${token}`;
  }

  async function createTrip(
    overrides: Partial<typeof tripInput> = {},
    key = randomUUID(),
  ) {
    const response = await client()
      .post('/trips')
      .set('Authorization', bearer(ownerToken))
      .set('Idempotency-Key', key)
      .send({ ...tripInput, ...overrides })
      .expect(201);
    return response.body as TripResponseDto;
  }

  async function createExpense(
    tripId: string,
    overrides: Partial<typeof expenseInput> = {},
    key = randomUUID(),
  ) {
    const response = await client()
      .post(`/trips/${tripId}/expenses`)
      .set('Authorization', bearer(ownerToken))
      .set('Idempotency-Key', key)
      .send({ ...expenseInput, ...overrides })
      .expect(201);
    return response.body as ExpenseResponseDto;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ExchangeRatesService)
      .useValue({ getRate })
      .compile();
    app = moduleRef.createNestApplication(new NodeAdapter());
    configureApplication(app);
    await app.init();
    prisma = app.get(PrismaService);

    const tokens: string[] = [];
    const ids: string[] = [];
    for (const email of emails) {
      const user = await client()
        .post('/auth/register')
        .send({ email, password })
        .expect(201);
      ids.push((user.body as { id: string }).id);
      const login = await client()
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
      tokens.push((login.body as { accessToken: string }).accessToken);
    }
    [ownerId] = ids;
    [ownerToken, otherToken] = tokens;
  });

  beforeEach(() => {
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
  });

  afterAll(async () => {
    try {
      if (prisma) {
        const users = await prisma.user.findMany({
          where: { email: { in: emails } },
          select: { id: true },
        });
        const userIds = users.map((user) => user.id);
        await prisma.$transaction([
          prisma.expense.deleteMany({
            where: { trip: { userId: { in: userIds } } },
          }),
          prisma.trip.deleteMany({ where: { userId: { in: userIds } } }),
          prisma.user.deleteMany({ where: { id: { in: userIds } } }),
        ]);
      }
    } finally {
      await app?.close();
    }
  });

  it('requires JWT, idempotency header and valid DTO data', async () => {
    await client().get('/trips').expect(401);
    await client()
      .post('/trips')
      .set('Authorization', bearer(ownerToken))
      .send(tripInput)
      .expect(400);
    for (const overrides of [
      { latitude: 91 },
      { countryCode: 'ZZ' },
      { timezone: 'Invalid/Timezone' },
      { startDate: '2027-02-30' },
      { budgetAmount: 10 },
      { budgetCurrency: 'JPY', budgetAmount: '1.01' },
      { userId: ownerId },
    ]) {
      await client()
        .post('/trips')
        .set('Authorization', bearer(ownerToken))
        .set('Idempotency-Key', randomUUID())
        .send({ ...tripInput, ...overrides })
        .expect(400);
    }
    await client()
      .get('/trips/not-a-uuid')
      .set('Authorization', bearer(ownerToken))
      .expect(400);
    await client()
      .get('/trips?limit=0')
      .set('Authorization', bearer(ownerToken))
      .expect(400);
  });

  it('persists trips, supports normalized retries and list pagination/status, and scopes access', async () => {
    const key = randomUUID();
    const [first, concurrent] = await Promise.all([
      createTrip({}, key),
      createTrip({}, key),
    ]);
    expect(concurrent.id).toBe(first.id);
    expect(
      await prisma.trip.count({
        where: { userId: ownerId, idempotencyKey: key },
      }),
    ).toBe(1);
    const retry = await createTrip(
      { budgetAmount: '1500', city: ' Tokyo ' },
      key,
    );
    expect(retry.id).toBe(first.id);
    expect(retry).not.toHaveProperty('requestHash');
    await client()
      .post('/trips')
      .set('Authorization', bearer(ownerToken))
      .set('Idempotency-Key', key)
      .send({ ...tripInput, name: 'Changed' })
      .expect(409);
    const second = await createTrip({ name: 'Another trip' });
    const completed = await createTrip({
      name: 'Past trip',
      startDate: '2020-01-01',
      endDate: '2020-01-02',
    });

    const pageOne = await client()
      .get('/trips?status=UPCOMING&limit=1')
      .set('Authorization', bearer(ownerToken))
      .expect(200);
    const firstPage = pageOne.body as {
      items: TripResponseDto[];
      nextCursor: string;
    };
    expect(firstPage.items).toHaveLength(1);
    expect(firstPage.nextCursor).toBe(firstPage.items[0].id);
    const pageTwo = await client()
      .get('/trips')
      .query({ status: 'UPCOMING', limit: 1, cursor: firstPage.nextCursor })
      .set('Authorization', bearer(ownerToken))
      .expect(200);
    const secondPage = pageTwo.body as { items: TripResponseDto[] };
    expect(secondPage.items[0].id).not.toBe(firstPage.items[0].id);
    expect([firstPage.items[0].id, secondPage.items[0].id]).toEqual(
      expect.arrayContaining([first.id, second.id]),
    );
    const past = await client()
      .get('/trips?status=COMPLETED')
      .set('Authorization', bearer(ownerToken))
      .expect(200);
    expect(past.body).toMatchObject({
      items: [{ id: completed.id, status: 'COMPLETED' }],
    });
    await client()
      .get(`/trips/${first.id}`)
      .set('Authorization', bearer(otherToken))
      .expect(404);
    const other = await client()
      .get('/trips')
      .set('Authorization', bearer(otherToken))
      .expect(200);
    expect(other.body).toEqual({ items: [], nextCursor: null });
    await client()
      .get('/trips')
      .query({ cursor: first.id })
      .set('Authorization', bearer(otherToken))
      .expect(404);
  });

  it('converts historical JPY expenses, deduplicates concurrent writes, and aggregates stored amounts', async () => {
    const trip = await createTrip();
    const key = randomUUID();
    const [first, concurrent] = await Promise.all([
      createExpense(trip.id, {}, key),
      createExpense(trip.id, {}, key),
    ]);
    expect(first.id).toBe(concurrent.id);
    expect(first).toMatchObject({
      amount: '12000',
      currency: 'JPY',
      convertedAmount: '82.65',
      convertedCurrency: 'USD',
      fxRate: '0.0068872',
      fxRateDate: '2024-01-05',
    });
    expect(
      await prisma.expense.count({
        where: { tripId: trip.id, idempotencyKey: key },
      }),
    ).toBe(1);
    const rateCalls = getRate.mock.calls.length;
    const retry = await createExpense(trip.id, { amount: '12000.0' }, key);
    expect(retry.id).toBe(first.id);
    expect(getRate.mock.calls.length).toBe(rateCalls);
    await client()
      .post(`/trips/${trip.id}/expenses`)
      .set('Authorization', bearer(ownerToken))
      .set('Idempotency-Key', key)
      .send({ ...expenseInput, amount: '12001' })
      .expect(409);
    const otherExpense = await createExpense(trip.id, {
      category: ExpenseCategory.TRANSPORT,
      description: 'Train',
      amount: '20.25',
      currency: 'USD',
      expenseDate: '2024-01-07',
    });
    expect(otherExpense).toMatchObject({
      convertedAmount: '20.25',
      fxRate: '1',
      fxRateDate: '2024-01-07',
    });
    expect(getRate.mock.calls.length).toBe(rateCalls);

    const summary = await client()
      .get(`/trips/${trip.id}/summary`)
      .set('Authorization', bearer(ownerToken))
      .expect(200);
    expect(summary.body).toMatchObject({
      budgetCurrency: 'USD',
      totalSpent: '102.90',
      remainingBudget: '1397.10',
      dailyTotals: [
        { date: '2024-01-06', amount: '82.65' },
        { date: '2024-01-07', amount: '20.25' },
      ],
      categoryTotals: [
        { category: 'FOOD', amount: '82.65' },
        { category: 'TRANSPORT', amount: '20.25' },
      ],
    });

    const list = await client()
      .get(`/trips/${trip.id}/expenses?limit=1`)
      .set('Authorization', bearer(ownerToken))
      .expect(200);
    expect(list.body).toMatchObject({
      items: [{ id: otherExpense.id }],
      nextCursor: otherExpense.id,
    });
    const next = await client()
      .get(`/trips/${trip.id}/expenses`)
      .query({ limit: 1, cursor: otherExpense.id })
      .set('Authorization', bearer(ownerToken))
      .expect(200);
    expect(next.body).toMatchObject({
      items: [{ id: first.id }],
      nextCursor: null,
    });
    const filtered = await client()
      .get(`/trips/${trip.id}/expenses`)
      .query({
        category: 'FOOD',
        startDate: '2024-01-06',
        endDate: '2024-01-06',
      })
      .set('Authorization', bearer(ownerToken))
      .expect(200);
    expect(filtered.body).toMatchObject({
      items: [{ id: first.id }],
      nextCursor: null,
    });

    await client()
      .get(`/trips/${trip.id}/expenses?startDate=2024-01-08&endDate=2024-01-01`)
      .set('Authorization', bearer(ownerToken))
      .expect(400);
    await client()
      .get(`/trips/${trip.id}/expenses`)
      .set('Authorization', bearer(otherToken))
      .expect(404);
    await client()
      .get(`/trips/${trip.id}/summary`)
      .set('Authorization', bearer(otherToken))
      .expect(404);
    await client()
      .post(`/trips/${trip.id}/expenses`)
      .set('Authorization', bearer(otherToken))
      .set('Idempotency-Key', randomUUID())
      .send(expenseInput)
      .expect(404);
    await client().get(`/trips/${trip.id}/summary`).expect(401);
  });

  it('handles zero expenses, overspending, and unavailable FX without partial writes', async () => {
    const trip = await createTrip({ budgetAmount: '1.00' });
    const empty = await client()
      .get(`/trips/${trip.id}/summary`)
      .set('Authorization', bearer(ownerToken))
      .expect(200);
    expect(empty.body).toMatchObject({
      totalSpent: '0.00',
      remainingBudget: '1.00',
      dailyTotals: [],
      categoryTotals: [],
    });
    await createExpense(trip.id, { currency: 'USD', amount: '2.00' });
    const overspent = await client()
      .get(`/trips/${trip.id}/summary`)
      .set('Authorization', bearer(ownerToken))
      .expect(200);
    expect(overspent.body).toMatchObject({
      totalSpent: '2.00',
      remainingBudget: '-1.00',
    });
    const key = randomUUID();
    getRate.mockRejectedValueOnce(
      new ServiceUnavailableException('Provider temporarily unavailable'),
    );
    await client()
      .post(`/trips/${trip.id}/expenses`)
      .set('Authorization', bearer(ownerToken))
      .set('Idempotency-Key', key)
      .send(expenseInput)
      .expect(503);
    expect(
      await prisma.expense.count({
        where: { tripId: trip.id, idempotencyKey: key },
      }),
    ).toBe(0);
    const retried = await createExpense(trip.id, {}, key);
    expect(retried.convertedAmount).toBe('82.65');
    await client()
      .post(`/trips/${trip.id}/expenses`)
      .set('Authorization', bearer(ownerToken))
      .set('Idempotency-Key', randomUUID())
      .send({ ...expenseInput, amount: '0' })
      .expect(400);
  });

  it('documents new protected routes and idempotency requirements in Swagger', async () => {
    const response = await client().get('/docs-json').expect(200);
    expect(response.body).toMatchObject({
      paths: {
        '/trips': {
          post: {
            security: [{ bearer: [] }],
          },
          get: { security: [{ bearer: [] }] },
        },
        '/trips/{id}/summary': { get: { security: [{ bearer: [] }] } },
        '/trips/{id}/expenses': {
          post: {
            security: [{ bearer: [] }],
          },
          get: { security: [{ bearer: [] }] },
        },
      },
    });
    const spec = response.body as {
      paths: Record<string, { post?: { parameters?: unknown[] } }>;
    };
    for (const path of ['/trips', '/trips/{id}/expenses']) {
      expect(spec.paths[path].post?.parameters).toContainEqual(
        expect.objectContaining({
          name: 'Idempotency-Key',
          in: 'header',
          required: true,
        }),
      );
    }
  });
});
