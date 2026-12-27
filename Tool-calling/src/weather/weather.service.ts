import { BadGatewayException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PublicApiCacheService } from '../public-api/public-api-cache.service';
import {
  dateRangeFields,
  parseProviderResponse,
  requestedCalendarDays,
  SourceMetadata,
  validateInput,
} from '../public-api/public-api.contracts';
import { PublicApiHttpService } from '../public-api/public-api-http.service';

const forecastInputSchema = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    ...dateRangeFields,
  })
  .refine((input) => input.startDate <= input.endDate, {
    path: ['endDate'],
    message: 'End date must be on or after start date',
  });

const forecastSchema = z.object({
  timezone: z.string().min(1),
  daily: z.object({
    time: z.array(z.iso.date()),
    temperature_2m_max: z.array(z.number().nullable()).nullish(),
    temperature_2m_min: z.array(z.number().nullable()).nullish(),
    precipitation_probability_max: z
      .array(z.number().min(0).max(100).nullable())
      .nullish(),
  }),
  daily_units: z
    .object({
      temperature_2m_max: z.literal('°C').optional(),
      temperature_2m_min: z.literal('°C').optional(),
      precipitation_probability_max: z.literal('%').optional(),
    })
    .optional(),
});

export interface DailyForecast {
  date: string;
  temperatureMin: number | null;
  temperatureMax: number | null;
  precipitationProbabilityMax: number | null;
}

export interface WeatherForecastResult {
  startDate: string;
  endDate: string;
  timezone: string;
  units: { temperature: '°C'; precipitationProbability: '%' };
  availability: 'complete' | 'partial' | 'unavailable';
  daily: DailyForecast[];
  source: SourceMetadata;
}

@Injectable()
export class WeatherService {
  constructor(
    private readonly publicApi: PublicApiHttpService,
    private readonly cache: PublicApiCacheService,
  ) {}

  async getForecast(
    input: z.input<typeof forecastInputSchema>,
  ): Promise<WeatherForecastResult> {
    const forecast = validateInput(forecastInputSchema, input);
    const { latitude, longitude, startDate, endDate } = forecast;
    return this.cache.remember(
      'weather',
      [latitude, longitude, startDate, endDate],
      () => this.fetchForecast(forecast),
    );
  }

  private async fetchForecast({
    latitude,
    longitude,
    startDate,
    endDate,
  }: z.output<typeof forecastInputSchema>): Promise<WeatherForecastResult> {
    const response = await this.publicApi.get(
      'weather',
      '/v1/forecast',
      {
        latitude,
        longitude,
        start_date: startDate,
        end_date: endDate,
        daily:
          'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
        timezone: 'auto',
        temperature_unit: 'celsius',
      },
      'Weather forecast is unavailable for the requested date range or location',
    );
    const forecast = parseProviderResponse(
      forecastSchema,
      response.data,
      response.source.provider,
    );
    const {
      time,
      temperature_2m_min,
      temperature_2m_max,
      precipitation_probability_max,
    } = forecast.daily;

    if (
      new Set(time).size !== time.length ||
      [
        temperature_2m_min,
        temperature_2m_max,
        precipitation_probability_max,
      ].some((values) => values && values.length > time.length)
    ) {
      throw new BadGatewayException(
        'Open-Meteo returned inconsistent forecast dates',
      );
    }

    const daily = time
      .map((date, index) => ({
        date,
        temperatureMin: temperature_2m_min?.[index] ?? null,
        temperatureMax: temperature_2m_max?.[index] ?? null,
        precipitationProbabilityMax:
          precipitation_probability_max?.[index] ?? null,
      }))
      .filter((day) => day.date >= startDate && day.date <= endDate)
      .sort((left, right) => left.date.localeCompare(right.date));

    const hasData = daily.some(
      (day) =>
        day.temperatureMin !== null ||
        day.temperatureMax !== null ||
        day.precipitationProbabilityMax !== null,
    );
    const isComplete =
      daily.length === requestedCalendarDays(startDate, endDate) &&
      daily.every(
        (day) =>
          day.temperatureMin !== null &&
          day.temperatureMax !== null &&
          day.precipitationProbabilityMax !== null,
      );

    return {
      startDate,
      endDate,
      timezone: forecast.timezone,
      units: { temperature: '°C', precipitationProbability: '%' },
      availability: !hasData
        ? 'unavailable'
        : isComplete
          ? 'complete'
          : 'partial',
      daily,
      source: response.source,
    };
  }
}
