import { HttpService } from '@nestjs/axios';
import {
  BadGatewayException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { AxiosError, AxiosHeaders } from 'axios';
import { PublicApiHttpService } from './public-api-http.service';

describe('PublicApiHttpService', () => {
  const get =
    jest.fn<(url: string) => Promise<{ data: unknown; status: number }>>();
  let moduleRef: TestingModule;
  let service: PublicApiHttpService;

  const failure = (status?: number) =>
    new AxiosError(
      'Private upstream detail',
      'ERR_BAD_RESPONSE',
      undefined,
      undefined,
      status === undefined
        ? undefined
        : {
            data: 'private response',
            status,
            statusText: 'Failed',
            headers: {},
            config: { headers: new AxiosHeaders() },
          },
    );

  beforeEach(async () => {
    get.mockReset();
    moduleRef = await Test.createTestingModule({
      providers: [
        PublicApiHttpService,
        { provide: HttpService, useValue: { axiosRef: { get } } },
        { provide: ConfigService, useValue: { get: () => 1 } },
      ],
    }).compile();
    service = moduleRef.get(PublicApiHttpService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('uses the allowlisted HTTPS host and encodes query parameters', async () => {
    get.mockResolvedValue({ data: { results: [] }, status: 200 });
    const result = await service.get(
      'geocoding',
      '/v1/search',
      { name: 'New York' },
      'Invalid',
    );
    expect(get).toHaveBeenCalledWith(
      'https://geocoding-api.open-meteo.com/v1/search?name=New+York',
    );
    expect(result.source).toMatchObject({ provider: 'Open-Meteo' });
    expect(result.data).toEqual({ results: [] });
  });

  it('rejects a URL outside the provider allowlist before sending a request', async () => {
    await expect(
      service.get('weather', '//example.com/forecast', {}, 'Invalid'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(get).not.toHaveBeenCalled();
  });

  it('retries a transient network failure and returns the successful response', async () => {
    get
      .mockRejectedValueOnce(failure())
      .mockResolvedValueOnce({ data: [], status: 200 });
    await expect(
      service.get('holidays', '/api/v4/Holidays/JP/2026', {}, 'Invalid'),
    ).resolves.toMatchObject({ data: [] });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('bounds retries for rate limits and returns a safe service-unavailable error', async () => {
    get.mockRejectedValue(failure(429));
    await expect(
      service.get('weather', '/v1/forecast', {}, 'Invalid'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('bounds retries after request timeouts and hides upstream details', async () => {
    get.mockRejectedValue(
      new AxiosError('Private timeout detail', 'ECONNABORTED'),
    );
    const result = service.get('weather', '/v1/forecast', {}, 'Invalid');
    await expect(result).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(result).rejects.not.toThrow('Private timeout detail');
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('does not retry an unsupported provider input', async () => {
    get.mockRejectedValue(failure(404));
    await expect(
      service.get('exchangeRates', '/v1/latest', {}, 'Unsupported currency'),
    ).rejects.toThrow('Unsupported currency');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('does not follow or retry a redirect response', async () => {
    get.mockRejectedValue(failure(302));
    await expect(
      service.get('geocoding', '/v1/search', {}, 'Invalid'),
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
