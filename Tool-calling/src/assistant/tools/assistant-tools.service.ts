import { Injectable } from '@nestjs/common';
import { tool, StructuredToolInterface } from '@langchain/core/tools';
import { z } from 'zod';
import { requestHash } from '../../common/idempotency';
import { DestinationsService } from '../../destinations/destinations.service';
import { ExchangeRatesService } from '../../exchange-rates/exchange-rates.service';
import {
  ExpensesService,
  normalizeExpenseInput,
} from '../../expenses/expenses.service';
import { HolidaysService } from '../../holidays/holidays.service';
import { SourceMetadata } from '../../public-api/public-api.contracts';
import { TripsService, normalizeTripInput } from '../../trips/trips.service';
import { WeatherService } from '../../weather/weather.service';
import * as schemas from './assistant-tools.schemas';
import { WriteToolName } from './write-intent';

export interface RegisteredTool {
  binding: StructuredToolInterface;
  provider?: string;
  write?: WriteToolName;
  validate(args: unknown): boolean;
  operationKey?(args: unknown): string;
  invoke(args: unknown): Promise<schemas.AssistantToolResult>;
}

type ToolData = { data: unknown; sources?: SourceMetadata[] };

function register<S extends z.ZodObject>(
  name: string,
  description: string,
  schema: S,
  run: (args: z.output<S>) => Promise<ToolData>,
  options: {
    provider?: string;
    write?: WriteToolName;
    key?: (args: z.output<S>) => string;
  } = {},
): RegisteredTool {
  const binding: StructuredToolInterface = tool(
    async (args: z.output<S>) => {
      const result = await run(args);
      return JSON.stringify({
        ok: true,
        data: result.data,
        sources: result.sources ?? [],
      });
    },
    { name, description, schema },
  );
  return {
    binding,
    provider: options.provider,
    write: options.write,
    validate: (args) => schema.safeParse(args).success,
    operationKey: options.key
      ? (args) => options.key!(schema.parse(args))
      : undefined,
    invoke: async (args) => {
      const result: unknown = await binding.invoke(schema.parse(args));
      if (typeof result !== 'string') throw new Error('Unexpected tool output');
      return schemas.toolResultSchema.parse(JSON.parse(result));
    },
  };
}

@Injectable()
export class AssistantToolsService {
  constructor(
    private readonly destinations: DestinationsService,
    private readonly weather: WeatherService,
    private readonly holidays: HolidaysService,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly trips: TripsService,
    private readonly expenses: ExpensesService,
  ) {}

  forTurn(userId: string, turnId: string): Map<string, RegisteredTool> {
    const tripKey = (args: z.infer<typeof schemas.createTripSchema>) =>
      'ai-' +
      requestHash({
        turnId,
        tool: 'create_trip',
        ...normalizeTripInput(args).normalized,
      });
    const expenseKey = (args: z.infer<typeof schemas.recordExpenseSchema>) =>
      'ai-' +
      requestHash({
        turnId,
        tool: 'record_expense',
        tripId: args.tripId,
        ...normalizeExpenseInput(args).normalized,
      });

    const entries = [
      register(
        'search_destinations',
        'Resolve a destination to matching cities, coordinates, country and timezone.',
        schemas.searchDestinationsSchema,
        async (args) => {
          const data = await this.destinations.search(args);
          return { data, sources: [data.source] };
        },
        { provider: 'Open-Meteo' },
      ),
      register(
        'get_weather_forecast',
        'Get daily weather forecast for resolved coordinates and dates.',
        schemas.getWeatherForecastSchema,
        async (args) => {
          const data = await this.weather.getForecast(args);
          return { data, sources: [data.source] };
        },
        { provider: 'Open-Meteo' },
      ),
      register(
        'get_public_holidays',
        'Find national public holidays over a date range.',
        schemas.getPublicHolidaysSchema,
        async (args) => {
          const data = await this.holidays.getPublicHolidays(args);
          return { data, sources: data.sources };
        },
        { provider: 'Nager.Date' },
      ),
      register(
        'get_exchange_rate',
        'Get a historical or latest reference exchange rate.',
        schemas.getExchangeRateSchema,
        async (args) => {
          const data = await this.exchangeRates.getRate(args);
          return { data, sources: [data.source] };
        },
      ),
      register(
        'list_trips',
        'List the authenticated traveler’s saved trips with optional filters.',
        schemas.listTripsSchema,
        async (args) => ({ data: await this.trips.listTrips(userId, args) }),
      ),
      register(
        'get_trip',
        'Read details of an owned trip by ID.',
        schemas.getTripSchema,
        async ({ tripId }) => ({
          data: await this.trips.getTrip(userId, tripId),
        }),
      ),
      register(
        'create_trip',
        'Save a trip only when the traveler explicitly requests saving it.',
        schemas.createTripSchema,
        async (args) => ({
          data: await this.trips.createTrip(userId, args, tripKey(args)),
        }),
        { write: 'create_trip', key: tripKey },
      ),
      register(
        'record_expense',
        'Record an expense only when the traveler explicitly requests recording it.',
        schemas.recordExpenseSchema,
        async ({ tripId, ...args }) => {
          const result = await this.expenses.createExpenseWithSource(
            userId,
            tripId,
            args,
            expenseKey({ tripId, ...args }),
          );
          return {
            data: result.expense,
            sources: result.source ? [result.source] : [],
          };
        },
        { write: 'record_expense', key: expenseKey },
      ),
      register(
        'get_trip_expenses',
        'List expenses for an owned trip with optional filters.',
        schemas.getTripExpensesSchema,
        async ({ tripId, ...args }) => ({
          data: await this.expenses.listExpenses(userId, tripId, args),
        }),
      ),
      register(
        'get_trip_summary',
        'Read totals, budget remaining and expense breakdown for an owned trip.',
        schemas.getTripSummarySchema,
        async ({ tripId }) => ({
          data: await this.trips.getTripSummary(userId, tripId),
        }),
      ),
    ];
    return new Map(entries.map((entry) => [entry.binding.name, entry]));
  }
}
