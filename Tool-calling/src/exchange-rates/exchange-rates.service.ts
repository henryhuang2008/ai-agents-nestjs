import {
  BadGatewayException,
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { z } from 'zod';
import { isSupportedCurrency } from '../common/domain/currency';
import { PublicApiCacheService } from '../public-api/public-api-cache.service';
import {
  parseProviderResponse,
  SourceMetadata,
  validateInput,
} from '../public-api/public-api.contracts';
import { PublicApiHttpService } from '../public-api/public-api-http.service';

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/)
  .refine(isSupportedCurrency, 'Unsupported ISO currency code');
const exchangeRateInputSchema = z.object({
  base: currencySchema,
  quote: currencySchema,
  date: z.iso.date().nullish(),
});

const exchangeRateSchema = z.object({
  amount: z.literal(1),
  base: z.string(),
  date: z.iso.date(),
  rates: z.record(z.string(), z.number().positive()),
});

export interface ExchangeRateResult {
  base: string;
  quote: string;
  rate: string;
  requestedDate: string | null;
  effectiveDate: string;
  source: SourceMetadata;
}

@Injectable()
export class ExchangeRatesService {
  constructor(
    private readonly publicApi: PublicApiHttpService,
    private readonly cache: PublicApiCacheService,
  ) {}

  async getRate(
    input: z.input<typeof exchangeRateInputSchema>,
  ): Promise<ExchangeRateResult> {
    const { base, quote, date } = validateInput(exchangeRateInputSchema, input);
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    if (date && date > today) {
      throw new BadRequestException(
        'Exchange rate date cannot be in the future',
      );
    }

    if (base === quote) {
      return {
        base,
        quote,
        rate: '1',
        requestedDate: date ?? null,
        effectiveDate: date ?? today,
        source: { provider: 'Local calculation', url: null, retrievedAt: now },
      };
    }

    const lookup = date && date < today ? 'historical-rate' : 'latest-rate';
    return this.cache.remember(lookup, [base, quote, date ?? 'latest'], () =>
      this.fetchRate(base, quote, date ?? undefined, today),
    );
  }

  private async fetchRate(
    base: string,
    quote: string,
    date: string | undefined,
    today: string,
  ): Promise<ExchangeRateResult> {
    const response = await this.publicApi.get(
      'exchangeRates',
      `/v1/${date ?? 'latest'}`,
      { base, symbols: quote },
      `Frankfurter has no reference rate for ${base} to ${quote} on the requested date`,
    );
    const result = parseProviderResponse(
      exchangeRateSchema,
      response.data,
      response.source.provider,
    );
    if (result.base !== base || result.date > (date ?? today)) {
      throw new BadGatewayException(
        'Frankfurter returned an inconsistent reference rate',
      );
    }

    const rate = result.rates[quote];
    if (rate === undefined) {
      throw new BadRequestException(
        `Frankfurter has no reference rate for ${base} to ${quote}`,
      );
    }

    return {
      base,
      quote,
      rate: String(rate),
      requestedDate: date ?? null,
      effectiveDate: result.date,
      source: response.source,
    };
  }
}
