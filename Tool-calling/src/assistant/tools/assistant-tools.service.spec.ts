import { Test } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { DestinationsService } from '../../destinations/destinations.service';
import { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';
import { ExpensesService } from '../../expenses/expenses.service';
import { HolidaysService } from '../../holidays/holidays.service';
import { TripsService } from '../../trips/trips.service';
import { WeatherService } from '../../weather/weather.service';
import { AssistantToolsService } from './assistant-tools.service';

describe('AssistantToolsService', () => {
  it('registers all ten typed tools and scopes durable writes to the user and turn', async () => {
    const tripId = 'f164d5a3-03ea-4a1b-a630-ace5a1e4cd71';
    const createTrip = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValue({ id: tripId });
    const getTrip = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValue({ id: tripId });
    const createExpenseWithSource = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValue({
        expense: { id: 'expense-id', tripId, fxRate: '0.01' },
        source: {
          provider: 'Frankfurter',
          url: 'https://api.frankfurter.dev/v1/2026-12-18',
          retrievedAt: '2026-12-19T12:00:00.000Z',
        },
      });
    const module = await Test.createTestingModule({
      providers: [
        AssistantToolsService,
        { provide: DestinationsService, useValue: {} },
        { provide: WeatherService, useValue: {} },
        { provide: HolidaysService, useValue: {} },
        { provide: ExchangeRatesService, useValue: {} },
        { provide: TripsService, useValue: { createTrip, getTrip } },
        { provide: ExpensesService, useValue: { createExpenseWithSource } },
      ],
    }).compile();
    const service = module.get(AssistantToolsService);
    const registry = service.forTurn('owner', 'turn');
    expect([...registry.keys()]).toEqual([
      'search_destinations',
      'get_weather_forecast',
      'get_public_holidays',
      'get_exchange_rate',
      'list_trips',
      'get_trip',
      'create_trip',
      'record_expense',
      'get_trip_expenses',
      'get_trip_summary',
    ]);
    const lookup = registry.get('get_trip')!;
    expect(lookup.validate({ tripId, userId: 'other' })).toBe(false);
    await lookup.invoke({ tripId });
    expect(getTrip).toHaveBeenCalledWith('owner', tripId);
    const trip = {
      name: 'Tokyo',
      city: 'Tokyo',
      countryCode: 'JP',
      latitude: 35.68,
      longitude: 139.69,
      timezone: 'Asia/Tokyo',
      startDate: '2027-01-01',
      endDate: '2027-01-05',
      budgetAmount: '1000',
      budgetCurrency: 'USD',
    };
    const create = registry.get('create_trip')!;
    const key = create.operationKey!(trip);
    expect(create.operationKey!({ ...trip, budgetAmount: '1000.00' })).toBe(
      key,
    );
    expect(
      service.forTurn('owner', 'another-turn').get('create_trip')!
        .operationKey!(trip),
    ).not.toBe(key);
    await create.invoke(trip);
    expect(createTrip).toHaveBeenCalledWith('owner', trip, key);
    const expense = {
      tripId,
      category: 'FOOD',
      description: 'Dinner',
      amount: '1200',
      currency: 'JPY',
      expenseDate: '2026-12-18',
    };
    const record = registry.get('record_expense')!;
    const result = await record.invoke(expense);
    expect(result).toMatchObject({
      ok: true,
      sources: [{ provider: 'Frankfurter' }],
    });
    const { tripId: id, ...dto } = expense;
    expect(createExpenseWithSource).toHaveBeenCalledWith(
      'owner',
      id,
      dto,
      record.operationKey!(expense),
    );
  });
});
