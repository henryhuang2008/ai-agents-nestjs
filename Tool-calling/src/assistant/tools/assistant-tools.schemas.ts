import { z } from 'zod';
import { isSupportedCurrency } from '../../common/domain/currency';
import { MONEY_PATTERN } from '../../common/domain/domain-values';
import { ExpenseCategory } from '../../generated/prisma/client';
import { TripStatus } from '../../trips/trip-status';

const date = z.iso.date().describe('Calendar date in YYYY-MM-DD format');
const currency = z
  .string()
  .regex(/^[A-Za-z]{3}$/)
  .refine(
    (value) => isSupportedCurrency(value.toUpperCase()),
    'Unsupported ISO currency code',
  );
const amount = z
  .string()
  .regex(MONEY_PATTERN)
  .describe('Positive decimal string, for example "12000" or "82.65"');
const countryCode = z
  .string()
  .regex(/^[A-Za-z]{2}$/)
  .describe('ISO alpha-2 country code, e.g. JP');
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const tripId = z
  .uuid()
  .describe('Owned trip UUID returned by the database tools');
const pagination = {
  cursor: z
    .uuid()
    .optional()
    .describe('Next page cursor from the previous tool result'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe('Number of results, default 20'),
};

export const searchDestinationsSchema = z
  .object({
    query: z.string().trim().min(1).describe('Destination city or place name'),
    limit: z.number().int().min(1).max(100).optional(),
  })
  .strict();

export const getWeatherForecastSchema = z
  .object({
    latitude,
    longitude,
    startDate: date,
    endDate: date,
  })
  .strict()
  .refine(
    (input) => input.startDate <= input.endDate,
    'End date must be on or after start date',
  );

export const getPublicHolidaysSchema = z
  .object({
    countryCode,
    startDate: date,
    endDate: date,
  })
  .strict()
  .refine(
    (input) => input.startDate <= input.endDate,
    'End date must be on or after start date',
  );

export const getExchangeRateSchema = z
  .object({
    base: currency.describe('Original currency, e.g. JPY'),
    quote: currency.describe('Target currency, e.g. USD'),
    date: date
      .nullish()
      .describe('Historical date, or null/omitted for latest available rate'),
  })
  .strict();

export const listTripsSchema = z
  .object({
    status: z.enum(TripStatus).optional(),
    ...pagination,
  })
  .strict();

export const getTripSchema = z.object({ tripId }).strict();

export const createTripSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    city: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .describe('Resolved destination city'),
    countryCode,
    latitude,
    longitude,
    timezone: z
      .string()
      .min(1)
      .max(64)
      .describe('Resolved IANA destination timezone'),
    startDate: date,
    endDate: date,
    budgetAmount: amount,
    budgetCurrency: currency,
  })
  .strict();

export const recordExpenseSchema = z
  .object({
    tripId,
    category: z.enum(ExpenseCategory),
    description: z.string().trim().min(1).max(500),
    amount,
    currency,
    expenseDate: date,
  })
  .strict();

export const getTripExpensesSchema = z
  .object({
    tripId,
    category: z.enum(ExpenseCategory).optional(),
    startDate: date.optional(),
    endDate: date.optional(),
    ...pagination,
  })
  .strict();

export const getTripSummarySchema = z.object({ tripId }).strict();

export const jsonObjectSchema = z.record(z.string(), z.json());

export const modelToolCallSchema = z.object({
  id: z.string().trim().min(1).max(128),
  name: z.string().trim().min(1).max(100),
  args: jsonObjectSchema,
});

export const storedToolCallsSchema = z.array(modelToolCallSchema);

export const toolSourceSchema = z.object({
  provider: z.enum([
    'Open-Meteo',
    'Nager.Date',
    'Frankfurter',
    'Local calculation',
  ]),
  url: z.string().nullable(),
  retrievedAt: z.iso.datetime(),
});

export const toolResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.json(),
    sources: z.array(toolSourceSchema),
  }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);

export type ModelToolCall = z.infer<typeof modelToolCallSchema>;
export type AssistantToolResult = z.infer<typeof toolResultSchema>;
