import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { PublicApiHttpService } from '../public-api/public-api-http.service';
import { PublicApiModule } from '../public-api/public-api.module';
import { SourceMetadata } from '../public-api/public-api.contracts';
import { DestinationsService } from './destinations.service';

describe('DestinationsService', () => {
  const get = jest.fn<PublicApiHttpService['get']>();
  const source: SourceMetadata = {
    provider: 'Open-Meteo',
    url: 'https://geocoding-api.open-meteo.com/v1/search',
    retrievedAt: '2026-12-19T00:00:00Z',
  };
  const tokyo = {
    id: 1,
    name: 'Tokyo',
    latitude: 35.68,
    longitude: 139.69,
    country_code: 'JP',
    country: 'Japan',
    admin1: 'Tokyo',
    timezone: 'Asia/Tokyo',
  };
  let moduleRef: TestingModule;
  let service: DestinationsService;

  beforeEach(async () => {
    get.mockReset();
    moduleRef = await Test.createTestingModule({
      imports: [PublicApiModule],
      providers: [DestinationsService],
    })
      .overrideProvider(PublicApiHttpService)
      .useValue({ get })
      .compile();
    service = moduleRef.get(DestinationsService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('shares a cached lookup for equivalent inputs and separates different limits', async () => {
    get.mockResolvedValue({ status: 200, source, data: { results: [tokyo] } });

    const [first, concurrent] = await Promise.all([
      service.search({ query: ' Tokyo ' }),
      service.search({ query: 'Tokyo', limit: 10 }),
    ]);
    expect(concurrent).toEqual(first);
    await expect(service.search({ query: 'Tokyo' })).resolves.toEqual(first);
    expect(first.source.retrievedAt).toBe(source.retrievedAt);
    expect(get).toHaveBeenCalledTimes(1);

    await service.search({ query: 'Tokyo', limit: 5 });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('fetches a new provider response after the destination TTL expires', async () => {
    const start = Date.parse(source.retrievedAt);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    try {
      const refreshed = { ...source, retrievedAt: '2026-12-20T00:00:01Z' };
      get
        .mockResolvedValueOnce({
          status: 200,
          source,
          data: { results: [tokyo] },
        })
        .mockResolvedValueOnce({
          status: 200,
          source: refreshed,
          data: { results: [tokyo] },
        });

      await service.search({ query: 'Tokyo' });
      clock.mockReturnValue(start + 86_399_000);
      await expect(service.search({ query: 'Tokyo' })).resolves.toMatchObject({
        source,
      });
      expect(get).toHaveBeenCalledTimes(1);

      clock.mockReturnValue(start + 86_401_000);
      await expect(service.search({ query: 'Tokyo' })).resolves.toMatchObject({
        source: refreshed,
      });
      expect(get).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it('normalizes matches, deduplicates provider IDs and preserves ambiguity', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: {
        results: [
          tokyo,
          tokyo,
          {
            ...tokyo,
            id: 2,
            country: 'Nepal',
            country_code: 'NP',
            timezone: 'Asia/Kathmandu',
          },
        ],
      },
    });
    const result = await service.search({ query: ' Tokyo ', limit: 3 });
    expect(result.matches).toHaveLength(2);
    expect(result.matches[0]).toMatchObject({
      name: 'Tokyo',
      latitude: 35.68,
      longitude: 139.69,
      countryCode: 'JP',
      timezone: 'Asia/Tokyo',
    });
    expect(result.isAmbiguous).toBe(true);
    expect(result.source).toEqual(source);
    expect(get).toHaveBeenCalledWith(
      'geocoding',
      '/v1/search',
      { name: 'Tokyo', count: 3, language: 'en', format: 'json' },
      expect.any(String),
    );
  });

  it('returns an empty result when the provider omits results', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: { generationtime_ms: 1 },
    });
    await expect(service.search({ query: 'missing' })).resolves.toMatchObject({
      matches: [],
      isAmbiguous: false,
    });
  });

  it('preserves missing location metadata for clarification', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: {
        results: [{ id: 4, name: 'Example', latitude: 0, longitude: 0 }],
      },
    });
    const result = await service.search({ query: 'Example' });
    expect(result.matches[0]).toMatchObject({
      countryCode: null,
      timezone: null,
    });
  });

  it('rejects a malformed provider response and retries the next lookup', async () => {
    get.mockResolvedValueOnce({
      status: 200,
      source,
      data: { results: [{ id: 1, name: 'Broken' }] },
    });
    await expect(service.search({ query: 'Broken' })).rejects.toBeInstanceOf(
      BadGatewayException,
    );
    get.mockResolvedValueOnce({ status: 200, source, data: { results: [] } });
    await expect(service.search({ query: 'Broken' })).resolves.toMatchObject({
      matches: [],
    });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('propagates an unavailable provider', async () => {
    get.mockRejectedValue(new ServiceUnavailableException());
    await expect(service.search({ query: 'Tokyo' })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
