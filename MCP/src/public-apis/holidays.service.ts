import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { HttpClientService } from '../common/http-client/http-client.service.js';
import { HttpClientError } from '../common/http-client/http-client.error.js';

export const holidayInput = z.object({
  countryCode: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .transform((code) => code.toUpperCase()),
  year: z.number().int().min(1000).max(9999),
});

const holidaySchema = z.array(
  z.object({
    date: z.iso.date(),
    localName: z.string(),
    name: z.string(),
    global: z.boolean(),
    counties: z.array(z.string()).nullable(),
    types: z.array(z.string()),
  }),
);

@Injectable()
export class HolidaysService {
  constructor(private readonly http: HttpClientService) {}

  async getHolidays(input: z.input<typeof holidayInput>) {
    const { countryCode, year } = holidayInput.parse(input);
    const url = new URL(
      `https://date.nager.at/api/v3/PublicHolidays/${year}/${countryCode}`,
    );
    try {
      const holidays = await this.http.getJson(url, holidaySchema);
      return {
        countryCode,
        year,
        holidays,
        sources: [{ provider: 'Nager.Date', url: url.href }],
      };
    } catch (error) {
      if (
        error instanceof HttpClientError &&
        (error.status === 404 || error.status === 400)
      ) {
        throw new HttpClientError(
          'status',
          `Public holidays are unavailable for ${countryCode} in ${year}.`,
          error.status,
        );
      }
      throw error;
    }
  }
}
