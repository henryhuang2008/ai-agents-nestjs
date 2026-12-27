import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PublicApiCacheService } from '../public-api/public-api-cache.service';
import {
  parseProviderResponse,
  SourceMetadata,
  validateInput,
} from '../public-api/public-api.contracts';
import { PublicApiHttpService } from '../public-api/public-api-http.service';

const searchSchema = z.object({
  query: z.string().trim().min(1),
  limit: z.number().int().min(1).max(100).default(10),
});

const destinationSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  country_code: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullish(),
  country: z.string().nullish(),
  admin1: z.string().nullish(),
  timezone: z.string().nullish(),
});

const geocodingSchema = z.object({
  results: z.array(destinationSchema).optional(),
});

export interface Destination {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  countryCode: string | null;
  country: string | null;
  region: string | null;
  timezone: string | null;
}

export interface DestinationSearchResult {
  query: string;
  matches: Destination[];
  isAmbiguous: boolean;
  source: SourceMetadata;
}

@Injectable()
export class DestinationsService {
  constructor(
    private readonly publicApi: PublicApiHttpService,
    private readonly cache: PublicApiCacheService,
  ) {}

  async search(
    input: z.input<typeof searchSchema>,
  ): Promise<DestinationSearchResult> {
    const { query, limit } = validateInput(searchSchema, input);
    return this.cache.remember('destinations', [query, limit], () =>
      this.fetchDestinations(query, limit),
    );
  }

  private async fetchDestinations(
    query: string,
    limit: number,
  ): Promise<DestinationSearchResult> {
    const response = await this.publicApi.get(
      'geocoding',
      '/v1/search',
      { name: query, count: limit, language: 'en', format: 'json' },
      'Open-Meteo could not search for this destination',
    );
    const { results } = parseProviderResponse(
      geocodingSchema,
      response.data,
      response.source.provider,
    );

    const matches = [
      ...new Map((results ?? []).map((result) => [result.id, result])).values(),
    ].map((result) => ({
      id: result.id,
      name: result.name,
      latitude: result.latitude,
      longitude: result.longitude,
      countryCode: result.country_code ?? null,
      country: result.country ?? null,
      region: result.admin1 ?? null,
      timezone: result.timezone ?? null,
    }));

    return {
      query,
      matches,
      isAmbiguous: matches.length > 1,
      source: response.source,
    };
  }
}
