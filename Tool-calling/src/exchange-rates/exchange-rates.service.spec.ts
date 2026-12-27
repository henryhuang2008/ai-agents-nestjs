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
import { ExchangeRatesService } from './exchange-rates.service';

describe('ExchangeRatesService', () => {
  const get = jest.fn<PublicApiHttpService['get']>();
  const source: SourceMetadata = {
    provider: 'Frankfurter',
    url: 'https://api.frankfurter.dev/v1/latest',
    retrievedAt: '2026-12-19T00:00:00Z',
  };
  let moduleRef: TestingModule;
  let service: ExchangeRatesService;

  beforeEach(async () => {
    get.mockReset();
    moduleRef = await Test.createTestingModule({
      imports: [PublicApiModule],
      providers: [ExchangeRatesService],
    })
      .overrideProvider(PublicApiHttpService)
      .useValue({ get })
      .compile();
    service = moduleRef.get(ExchangeRatesService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('keeps latest and historical lookups separate for the same currency pair', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: {
        amount: 1,
        base: 'USD',
        date: '2024-01-05',
        rates: { JPY: 144.6 },
      },
    });

    const pair = { base: 'USD', quote: 'JPY' };
    const latest = await service.getRate(pair);
    const historical = await service.getRate({ ...pair, date: '2024-01-06' });

    await expect(service.getRate({ ...pair, date: null })).resolves.toEqual(
      latest,
    );
    await expect(
      service.getRate({ ...pair, date: '2024-01-06' }),
    ).resolves.toEqual(historical);
    expect(latest.requestedDate).toBeNull();
    expect(historical.requestedDate).toBe('2024-01-06');
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('returns the latest rate as a decimal string with its effective date', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: {
        amount: 1,
        base: 'USD',
        date: '2024-01-05',
        rates: { JPY: 144.6 },
      },
    });
    const result = await service.getRate({ base: 'usd', quote: 'jpy' });
    expect(result).toMatchObject({
      base: 'USD',
      quote: 'JPY',
      rate: '144.6',
      requestedDate: null,
      effectiveDate: '2024-01-05',
      source,
    });
    expect(get).toHaveBeenCalledWith(
      'exchangeRates',
      '/v1/latest',
      { base: 'USD', symbols: 'JPY' },
      expect.any(String),
    );
  });

  it('preserves the earlier effective business-day rate for a historical weekend', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: {
        amount: 1,
        base: 'JPY',
        date: '2024-01-05',
        rates: { USD: 0.0068872 },
      },
    });
    const result = await service.getRate({
      base: 'JPY',
      quote: 'USD',
      date: '2024-01-06',
    });
    expect(result).toMatchObject({
      requestedDate: '2024-01-06',
      effectiveDate: '2024-01-05',
      rate: '0.0068872',
    });
    expect(get).toHaveBeenCalledWith(
      'exchangeRates',
      '/v1/2024-01-06',
      { base: 'JPY', symbols: 'USD' },
      expect.any(String),
    );
  });

  it('returns rate 1 locally for equal currencies', async () => {
    await expect(
      service.getRate({ base: 'JPY', quote: 'jpy', date: '2024-01-06' }),
    ).resolves.toMatchObject({
      rate: '1',
      effectiveDate: '2024-01-06',
      source: { provider: 'Local calculation', url: null },
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([{ quote: 'ZZZ' }, { date: '9999-12-31' }, { date: '2026-02-30' }])(
    'rejects invalid currency or date input',
    async (overrides) => {
      await expect(
        service.getRate({ base: 'USD', quote: 'JPY', ...overrides }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(get).not.toHaveBeenCalled();
    },
  );

  it('reports an unsupported provider currency pair', async () => {
    get.mockRejectedValue(new BadRequestException('Unsupported pair'));
    await expect(
      service.getRate({ base: 'USD', quote: 'VND' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a missing requested quote', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: { amount: 1, base: 'USD', date: '2024-01-05', rates: {} },
    });
    await expect(
      service.getRate({ base: 'USD', quote: 'JPY' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects malformed and future-effective historical rate responses', async () => {
    get
      .mockResolvedValueOnce({
        status: 200,
        source,
        data: { amount: 1, base: 'USD', date: '2024-01-05', rates: { JPY: 0 } },
      })
      .mockResolvedValueOnce({
        status: 200,
        source,
        data: {
          amount: 1,
          base: 'USD',
          date: '2024-01-08',
          rates: { JPY: 145 },
        },
      });
    await expect(
      service.getRate({ base: 'USD', quote: 'JPY' }),
    ).rejects.toBeInstanceOf(BadGatewayException);
    await expect(
      service.getRate({ base: 'USD', quote: 'JPY', date: '2024-01-06' }),
    ).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('propagates transient provider failures', async () => {
    get.mockRejectedValue(new ServiceUnavailableException());
    await expect(
      service.getRate({ base: 'USD', quote: 'JPY' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
