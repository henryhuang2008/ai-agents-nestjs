import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { HttpClientService } from '../common/http-client/http-client.service.js';
import { HttpClientError } from '../common/http-client/http-client.error.js';
import { CountriesService } from './countries.service.js';

describe('CountriesService', () => {
  const http = new HttpClientService(
    new ConfigService({ HTTP_TIMEOUT_MS: 10000 }),
  );
  const service = new CountriesService(http);
  const request = jest.spyOn(http, 'getJson');
  beforeEach(() => {
    request.mockReset();
  });

  it('normalizes multiple matching countries', async () => {
    request.mockResolvedValue([
      {
        name: 'Congo',
        alpha2Code: 'CG',
        capital: 'Brazzaville',
        currencies: [{ code: 'XAF' }],
      },
      {
        name: 'DR Congo',
        alpha2Code: 'CD',
        capital: 'Kinshasa',
        currencies: [{ code: 'CDF' }],
      },
    ]);
    const result = await service.getCountry({ name: ' Congo ' });
    expect(result.countries.map((country) => country.countryCode)).toEqual([
      'CG',
      'CD',
    ]);
    expect(result.countries[0].currencies).toEqual(['XAF']);
    expect(result.sources[0].url).toContain('/name/Congo');
  });

  it('returns no countries on 404', async () => {
    request.mockRejectedValue(new HttpClientError('status', 'Not found', 404));
    await expect(
      service.getCountry({ name: 'Unknown' }),
    ).resolves.toMatchObject({ countries: [] });
  });

  it('propagates other provider errors', async () => {
    request.mockRejectedValue(new HttpClientError('status', 'Busy', 429));
    await expect(service.getCountry({ name: 'Japan' })).rejects.toMatchObject({
      status: 429,
    });
  });
});
