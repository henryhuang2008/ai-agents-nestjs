import { HttpService } from '@nestjs/axios';
import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isAxiosError } from 'axios';
import { setTimeout as delay } from 'node:timers/promises';
import { Environment } from '../config/environment';
import { SourceMetadata } from './public-api.contracts';

const providers = {
  geocoding: {
    origin: 'https://geocoding-api.open-meteo.com',
    name: 'Open-Meteo',
  },
  weather: { origin: 'https://api.open-meteo.com', name: 'Open-Meteo' },
  holidays: { origin: 'https://nagerholidays.com', name: 'Nager.Date' },
  exchangeRates: { origin: 'https://api.frankfurter.dev', name: 'Frankfurter' },
} as const;

type Provider = keyof typeof providers;

export interface PublicApiResponse {
  data: unknown;
  status: number;
  source: SourceMetadata;
}

@Injectable()
export class PublicApiHttpService {
  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async get(
    provider: Provider,
    path: string,
    params: Record<string, string | number>,
    invalidRequestMessage: string,
  ): Promise<PublicApiResponse> {
    const { origin, name } = providers[provider];
    const url = new URL(path, origin);
    if (
      !path.startsWith('/') ||
      url.origin !== origin ||
      url.username ||
      url.password
    ) {
      throw new BadRequestException('Invalid public API endpoint');
    }

    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, String(value));
    }

    const maxRetries = this.config.get('HTTP_MAX_RETRIES', { infer: true });
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await this.http.axiosRef.get<unknown>(url.toString());

        return {
          data: response.data,
          status: response.status,
          source: {
            provider: name,
            url: url.toString(),
            retrievedAt: new Date().toISOString(),
          },
        };
      } catch (error) {
        if (!isAxiosError(error)) throw error;

        const status = error.response?.status;
        const transient =
          status === undefined ||
          status === 408 ||
          status === 429 ||
          (status >= 500 && status <= 599);

        if (transient && attempt < maxRetries) {
          await delay(Math.min(200 * 2 ** attempt, 1000));
          continue;
        }

        if (status === 400 || status === 404 || status === 422) {
          throw new BadRequestException(invalidRequestMessage);
        }

        if (transient) {
          throw new ServiceUnavailableException(
            `${name} is temporarily unavailable`,
          );
        }

        throw new BadGatewayException(
          `${name} returned an unsuccessful response`,
        );
      }
    }
  }
}
