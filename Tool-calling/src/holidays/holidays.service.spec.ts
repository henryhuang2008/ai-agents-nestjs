import {
  BadGatewayException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { PublicApiHttpService } from '../public-api/public-api-http.service';
import { PublicApiModule } from '../public-api/public-api.module';
import { SourceMetadata } from '../public-api/public-api.contracts';
import { HolidaysService } from './holidays.service';

describe('HolidaysService', () => {
  const get = jest.fn<PublicApiHttpService['get']>();
  const source: SourceMetadata = {
    provider: 'Nager.Date',
    url: 'https://nagerholidays.com/api/v4/Holidays/JP/2026',
    retrievedAt: '2026-12-19T00:00:00Z',
  };
  const input = {
    countryCode: 'jp',
    startDate: '2026-12-25',
    endDate: '2027-01-03',
  };
  const holiday = {
    date: '2027-01-01',
    name: "New Year's Day",
    countryCode: 'JP',
    nationalHoliday: true,
    holidayTypes: ['Public'],
  };
  let moduleRef: TestingModule;
  let service: HolidaysService;

  beforeEach(async () => {
    get.mockReset();
    moduleRef = await Test.createTestingModule({
      imports: [PublicApiModule],
      providers: [HolidaysService],
    })
      .overrideProvider(PublicApiHttpService)
      .useValue({ get })
      .compile();
    service = moduleRef.get(HolidaysService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('queries both calendar years using v4 and filters national public holidays to the trip window', async () => {
    get
      .mockResolvedValueOnce({
        status: 200,
        source,
        data: [
          { ...holiday, date: '2026-12-24', name: 'Outside window' },
          {
            ...holiday,
            date: '2026-12-25',
            name: 'Regional',
            nationalHoliday: false,
          },
          {
            ...holiday,
            date: '2026-12-26',
            name: 'Observance',
            holidayTypes: ['Observance'],
          },
          {
            ...holiday,
            date: '2026-12-31',
            name: 'Synthetic national holiday',
          },
        ],
      })
      .mockResolvedValueOnce({
        status: 200,
        source: {
          ...source,
          url: 'https://nagerholidays.com/api/v4/Holidays/JP/2027',
        },
        data: [holiday],
      });
    const result = await service.getPublicHolidays(input);
    expect(get).toHaveBeenNthCalledWith(
      1,
      'holidays',
      '/api/v4/Holidays/JP/2026',
      {},
      expect.any(String),
    );
    expect(get).toHaveBeenNthCalledWith(
      2,
      'holidays',
      '/api/v4/Holidays/JP/2027',
      {},
      expect.any(String),
    );
    expect(result.holidays).toEqual([
      {
        date: '2026-12-31',
        name: 'Synthetic national holiday',
        countryCode: 'JP',
        types: ['Public'],
      },
      {
        date: '2027-01-01',
        name: "New Year's Day",
        countryCode: 'JP',
        types: ['Public'],
      },
    ]);
    expect(result.sources).toHaveLength(2);
  });

  it('returns an empty list for a holiday-free date window or no-content response', async () => {
    get
      .mockResolvedValueOnce({ status: 200, source, data: [] })
      .mockResolvedValueOnce({ status: 204, source, data: '' });
    await expect(service.getPublicHolidays(input)).resolves.toMatchObject({
      holidays: [],
    });
  });

  it('propagates unsupported country errors', async () => {
    get.mockRejectedValue(new BadRequestException('Unsupported country'));
    await expect(
      service.getPublicHolidays({ ...input, countryCode: 'ZZ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    { countryCode: 'JPN' },
    { endDate: '2026-01-01' },
    { endDate: '2037-01-01' },
  ])('rejects invalid or excessive date windows', async (overrides) => {
    await expect(
      service.getPublicHolidays({ ...input, ...overrides }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(get).not.toHaveBeenCalled();
  });

  it('rejects holidays that do not match the requested country and year', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: [{ ...holiday, countryCode: 'US' }],
    });
    await expect(service.getPublicHolidays(input)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('propagates provider outages', async () => {
    get.mockRejectedValue(new ServiceUnavailableException());
    await expect(service.getPublicHolidays(input)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
