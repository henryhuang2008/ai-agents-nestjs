import {
  BadGatewayException,
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { z } from 'zod';
import { PublicApiCacheService } from '../public-api/public-api-cache.service';
import {
  dateRangeFields,
  parseProviderResponse,
  SourceMetadata,
  validateInput,
} from '../public-api/public-api.contracts';
import { PublicApiHttpService } from '../public-api/public-api-http.service';

const holidayInputSchema = z
  .object({
    countryCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/),
    ...dateRangeFields,
  })
  .refine((input) => input.startDate <= input.endDate, {
    path: ['endDate'],
    message: 'End date must be on or after start date',
  });

const holidaysSchema = z.array(
  z.object({
    date: z.iso.date(),
    name: z.string().min(1),
    countryCode: z.string().regex(/^[A-Z]{2}$/),
    nationalHoliday: z.boolean(),
    holidayTypes: z.array(z.string()),
  }),
);

export interface PublicHoliday {
  date: string;
  name: string;
  countryCode: string;
  types: string[];
}

export interface HolidaysResult {
  countryCode: string;
  startDate: string;
  endDate: string;
  holidays: PublicHoliday[];
  sources: SourceMetadata[];
}

@Injectable()
export class HolidaysService {
  constructor(
    private readonly publicApi: PublicApiHttpService,
    private readonly cache: PublicApiCacheService,
  ) {}

  async getPublicHolidays(
    input: z.input<typeof holidayInputSchema>,
  ): Promise<HolidaysResult> {
    const request = validateInput(holidayInputSchema, input);
    const { countryCode, startDate, endDate } = request;
    const firstYear = Number(startDate.slice(0, 4));
    const lastYear = Number(endDate.slice(0, 4));
    if (lastYear - firstYear + 1 > 10) {
      throw new BadRequestException(
        'Holiday search supports up to 10 calendar years per request',
      );
    }

    return this.cache.remember(
      'holidays',
      [countryCode, startDate, endDate],
      () => this.fetchPublicHolidays(request, firstYear, lastYear),
    );
  }

  private async fetchPublicHolidays(
    { countryCode, startDate, endDate }: z.output<typeof holidayInputSchema>,
    firstYear: number,
    lastYear: number,
  ): Promise<HolidaysResult> {
    const holidays: PublicHoliday[] = [];
    const sources: SourceMetadata[] = [];
    for (let year = firstYear; year <= lastYear; year++) {
      const response = await this.publicApi.get(
        'holidays',
        `/api/v4/Holidays/${countryCode}/${year}`,
        {},
        `Nager.Date has no holiday data for ${countryCode} in ${year}`,
      );
      sources.push(response.source);
      if (response.status === 204) continue;

      const providerHolidays = parseProviderResponse(
        holidaysSchema,
        response.data,
        response.source.provider,
      );
      for (const holiday of providerHolidays) {
        if (
          holiday.countryCode !== countryCode ||
          Number(holiday.date.slice(0, 4)) !== year
        ) {
          throw new BadGatewayException(
            'Nager.Date returned holidays for a different country or year',
          );
        }
        if (
          holiday.nationalHoliday &&
          holiday.holidayTypes.includes('Public') &&
          holiday.date >= startDate &&
          holiday.date <= endDate
        ) {
          holidays.push({
            date: holiday.date,
            name: holiday.name,
            countryCode: holiday.countryCode,
            types: holiday.holidayTypes,
          });
        }
      }
    }

    holidays.sort(
      (left, right) =>
        left.date.localeCompare(right.date) ||
        left.name.localeCompare(right.name),
    );
    return { countryCode, startDate, endDate, holidays, sources };
  }
}
