import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { PublicApiHttpService } from '../public-api/public-api-http.service';
import { PublicApiModule } from '../public-api/public-api.module';
import { SourceMetadata } from '../public-api/public-api.contracts';
import { WeatherService } from './weather.service';

describe('WeatherService', () => {
  const get = jest.fn<PublicApiHttpService['get']>();
  const source: SourceMetadata = {
    provider: 'Open-Meteo',
    url: 'https://api.open-meteo.com/v1/forecast',
    retrievedAt: '2026-12-19T00:00:00Z',
  };
  const input = {
    latitude: 35.68,
    longitude: 139.69,
    startDate: '2026-12-19',
    endDate: '2026-12-20',
  };
  const forecast = {
    timezone: 'Asia/Tokyo',
    daily: {
      time: ['2026-12-19', '2026-12-20'],
      temperature_2m_min: [5, 6],
      temperature_2m_max: [10, 11],
      precipitation_probability_max: [0, 20],
    },
    daily_units: {
      temperature_2m_min: '°C',
      temperature_2m_max: '°C',
      precipitation_probability_max: '%',
    },
  };
  let moduleRef: TestingModule;
  let service: WeatherService;

  beforeEach(async () => {
    get.mockReset();
    moduleRef = await Test.createTestingModule({
      imports: [PublicApiModule],
      providers: [WeatherService],
    })
      .overrideProvider(PublicApiHttpService)
      .useValue({ get })
      .compile();
    service = moduleRef.get(WeatherService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('returns normalized daily forecasts, local dates, zero precipitation and units', async () => {
    get.mockResolvedValue({ status: 200, source, data: forecast });
    const result = await service.getForecast(input);
    expect(result).toMatchObject({
      timezone: 'Asia/Tokyo',
      availability: 'complete',
      units: { temperature: '°C', precipitationProbability: '%' },
      source,
      daily: [
        {
          date: '2026-12-19',
          temperatureMin: 5,
          temperatureMax: 10,
          precipitationProbabilityMax: 0,
        },
        {
          date: '2026-12-20',
          temperatureMin: 6,
          temperatureMax: 11,
          precipitationProbabilityMax: 20,
        },
      ],
    });
    expect(get).toHaveBeenCalledWith(
      'weather',
      '/v1/forecast',
      expect.objectContaining({
        latitude: input.latitude,
        start_date: input.startDate,
        end_date: input.endDate,
        timezone: 'auto',
      }),
      expect.any(String),
    );
  });

  it('returns null for missing readings and identifies partial forecasts', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: {
        ...forecast,
        daily: { time: ['2026-12-19'], temperature_2m_max: [10] },
      },
    });
    const result = await service.getForecast(input);
    expect(result).toMatchObject({
      availability: 'partial',
      daily: [
        {
          temperatureMax: 10,
          temperatureMin: null,
          precipitationProbabilityMax: null,
        },
      ],
    });
  });

  it('identifies an unavailable forecast when no actual readings exist', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: { ...forecast, daily: { time: [], temperature_2m_max: [] } },
    });
    await expect(service.getForecast(input)).resolves.toMatchObject({
      availability: 'unavailable',
      daily: [],
    });
  });

  it.each([
    { latitude: 91 },
    { longitude: -181 },
    { endDate: '2026-12-18' },
    { startDate: '2026-02-30' },
  ])('rejects invalid query values', async (overrides) => {
    await expect(
      service.getForecast({ ...input, ...overrides }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(get).not.toHaveBeenCalled();
  });

  it('propagates a provider date-range rejection instead of inventing a forecast', async () => {
    get.mockRejectedValue(
      new BadRequestException(
        'Weather forecast is unavailable for the requested date range or location',
      ),
    );
    await expect(service.getForecast(input)).rejects.toThrow(
      'Weather forecast is unavailable',
    );
  });

  it('rejects duplicated date rows', async () => {
    get.mockResolvedValue({
      status: 200,
      source,
      data: {
        ...forecast,
        daily: { ...forecast.daily, time: ['2026-12-19', '2026-12-19'] },
      },
    });
    await expect(service.getForecast(input)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });
});
