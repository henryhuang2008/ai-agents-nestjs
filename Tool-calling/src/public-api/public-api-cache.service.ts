import { CACHE_MANAGER, type Cache } from '@nestjs/cache-manager';
import { Inject, Injectable } from '@nestjs/common';

const minute = 60_000;
const day = 24 * 60 * minute;

const ttlByLookup = {
  destinations: day,
  weather: 10 * minute,
  holidays: day,
  'latest-rate': 15 * minute,
  'historical-rate': day,
};

@Injectable()
export class PublicApiCacheService {
  constructor(@Inject(CACHE_MANAGER) private readonly cache: Cache) {}

  remember<T>(
    lookup: keyof typeof ttlByLookup,
    parameters: readonly (string | number)[],
    load: () => Promise<T>,
  ): Promise<T> {
    const key = `public-api:v1:${lookup}:${JSON.stringify(parameters)}`;
    return this.cache.wrap(key, load, ttlByLookup[lookup]);
  }
}
