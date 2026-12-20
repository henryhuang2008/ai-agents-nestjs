import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { HttpClientService } from '../common/http-client/http-client.service.js';
import { HttpClientError } from '../common/http-client/http-client.error.js';

export const countryInput = z.object({
  name: z.string().trim().min(1).max(100),
});

const countriesSchema = z.array(
  z.object({
    name: z.string(),
    alpha2Code: z.string().length(2),
    capital: z.string().nullish(),
    region: z.string().nullish(),
    population: z.number().nullish(),
    currencies: z.array(z.object({ code: z.string().nullish() })).nullish(),
  }),
);

@Injectable()
export class CountriesService {
  constructor(private readonly http: HttpClientService) {}

  async getCountry(input: z.input<typeof countryInput>) {
    const { name } = countryInput.parse(input);
    const url = new URL(
      `https://countries.dev/countries/name/${encodeURIComponent(name)}`,
    );
    const sources = [{ provider: 'API Countries', url: url.href }];
    try {
      const countries = await this.http.getJson(url, countriesSchema);
      return {
        countries: countries.map((country) => ({
          name: country.name,
          countryCode: country.alpha2Code,
          capital: country.capital ?? null,
          region: country.region ?? null,
          population: country.population ?? null,
          currencies: (country.currencies ?? []).flatMap(({ code }) =>
            code ? [code] : [],
          ),
        })),
        sources,
      };
    } catch (error) {
      if (error instanceof HttpClientError && error.status === 404)
        return { countries: [], sources };
      throw error;
    }
  }
}
