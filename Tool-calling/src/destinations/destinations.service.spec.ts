import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { PublicApiHttpService } from '../public-api/public-api-http.service';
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
      providers: [
        DestinationsService,
        { provide: PublicApiHttpService, useValue: { get } },
      ],
    }).compile();
    service = moduleRef.get(DestinationsService);
  });

  afterEach(async () => {
    await moduleRef.close();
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

  it('rejects a malformed provider response', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: { results: [{ id: 1, name: 'Broken' }] },
    });
    await expect(service.search({ query: 'Broken' })).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('propagates an unavailable provider', async () => {
    get.mockRejectedValue(new ServiceUnavailableException());
    await expect(service.search({ query: 'Tokyo' })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
