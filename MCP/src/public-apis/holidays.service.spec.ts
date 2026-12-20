import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { HttpClientService } from '../common/http-client/http-client.service.js';
import { HttpClientError } from '../common/http-client/http-client.error.js';
import { HolidaysService } from './holidays.service.js';

describe('HolidaysService', () => {
  const http = new HttpClientService(
    new ConfigService({ HTTP_TIMEOUT_MS: 10000 }),
  );
  const service = new HolidaysService(http);
  const request = jest.spyOn(http, 'getJson');
  beforeEach(() => {
    request.mockReset();
  });

  it('normalizes the country code and returns holiday data and sources', async () => {
    request.mockResolvedValue([
      {
        date: '2027-01-01',
        name: 'New Year’s Day',
        localName: '元日',
        global: true,
        counties: null,
        types: ['Public'],
      },
    ]);
    const result = await service.getHolidays({ countryCode: 'jp', year: 2027 });
    expect(result.countryCode).toBe('JP');
    expect(result.holidays).toHaveLength(1);
    expect(result.sources[0].url).toContain('/2027/JP');
  });

  it('preserves a valid empty result', async () => {
    request.mockResolvedValue([]);
    await expect(
      service.getHolidays({ countryCode: 'JP', year: 2027 }),
    ).resolves.toMatchObject({ holidays: [] });
  });

  it('rejects invalid input before requesting data', async () => {
    await expect(
      service.getHolidays({ countryCode: 'JPN', year: 2027 }),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('reports an unsupported country', async () => {
    request.mockRejectedValue(new HttpClientError('status', 'Not found', 404));
    await expect(
      service.getHolidays({ countryCode: 'ZZ', year: 2027 }),
    ).rejects.toThrow('unavailable for ZZ');
  });
});
