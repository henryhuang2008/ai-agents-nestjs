# Stage 4 — Public API integrations

**Status:** Complete. Build, lint, 56 unit tests, nine E2E tests and the live provider checks passed.

The four feature services normalize external API responses for the future REST domain and LangChain tools. They are registered as injectable NestJS providers. The currency service is available for expense conversion in Stage 5, and the four services are available for the tool registry in Stage 7.

## Service contracts

| Service method | Input | Normalized output |
|---|---|---|
| `DestinationsService.search` | `{ query, limit? }`, default 10, provider maximum 100 | Query, unique destination matches, ambiguity flag, source metadata. |
| `WeatherService.getForecast` | `{ latitude, longitude, startDate, endDate }` | Local timezone, dates, temperature and precipitation units, daily readings, availability, source metadata. |
| `HolidaysService.getPublicHolidays` | `{ countryCode, startDate, endDate }` | National public holidays in date window, one source per requested calendar year. |
| `ExchangeRatesService.getRate` | `{ base, quote, date? }` | Currency pair, decimal-string rate, requested date, effective date, source metadata. |

Calendar dates use `YYYY-MM-DD`. Coordinates must be within geographic bounds. Country and currency codes are normalized to uppercase. Dates and currency amounts can be consumed by the future tool and domain layers without using raw provider payloads.

`SourceMetadata` records the provider, request URL and UTC retrieval timestamp. For a same-currency exchange the provider is `Local calculation` and the URL is null, because multiplication by rate 1 uses no network data.

## Provider details and supported ranges

### Open-Meteo

- Geocoding: `GET https://geocoding-api.open-meteo.com/v1/search` with name, result count, English language and JSON format. The service maps coordinates, country code, country, region and timezone. Duplicate provider IDs are removed. Distinct places with matching names remain selectable. Missing country or timezone is represented as null.
- Forecast: `GET https://api.open-meteo.com/v1/forecast` with coordinates, date range, daily temperature minimum/maximum, precipitation probability maximum, Celsius and automatic local timezone. Forecasts are available up to the provider's published 16-day horizon. Rejected or unavailable requested dates produce an explicit availability response or input error. Missing readings are returned as null. Coverage is marked `complete`, `partial` or `unavailable`.
- The free public API requires no API key and is for non-commercial use under the provider's terms. Attribution is required for data under CC BY 4.0. The project is configured for the learning/portfolio use case. [Open-Meteo project and terms](https://github.com/open-meteo/open-meteo) · [Forecast documentation](https://open-meteo.com/en/docs) · [Geocoding documentation](https://open-meteo.com/en/docs/geocoding-api)

### Nager.Date

- Use `GET https://nagerholidays.com/api/v4/Holidays/{countryCode}/{year}`. The official Nager.Date documentation announces v3 end of life on January 31, 2027, so Stage 4 uses v4. The public community endpoint requires no API key.
- The v4 contract uses `nationalHoliday` and `holidayTypes`. The service selects nationwide entries whose types include `Public`, preserves the English name and sorts by date. Regional holidays and other observances are outside this service's national public holiday contract.
- Multi-year windows make one request per calendar year and filter the individual results. A call supports up to ten calendar years to bound provider request volume. Country and year availability is handled by Nager.Date. An empty response yields an empty list and an unsupported input yields a controlled error.
- [Nager.Date v4 contract and v3 retirement](https://github.com/nager/Nager.Date/blob/main/doc/examples/rest-api.md) · [Current provider website](https://nagerholidays.com/api)

### Frankfurter

- `GET https://api.frankfurter.dev/v1/latest` or `/v1/{date}` with `base` and `symbols` for the reference currency pair. The service uses the v1 contract from the approved project plan. The provider marks v1 deprecated after the v2 release but states that v1 remains available indefinitely. [Frankfurter v1](https://frankfurter.dev/v1/) · [Provider changelog](https://github.com/lineofflight/frankfurter/blob/main/CHANGELOG.md)
- The provider returns an actual effective reference-rate date. Weekends and holidays may use an earlier available business day. Future dates are rejected and unsupported historical or currency combinations are reported as input errors. Historical coverage depends on the currency pair.
- The v1 currency catalogue returned 30 codes during Stage 4 verification: `AUD BRL CAD CHF CNY CZK DKK EUR GBP HKD HUF IDR ILS INR ISK JPY KRW MXN MYR NOK NZD PHP PLN RON SEK SGD THB TRY USD ZAR`. The live rate endpoint remains responsible for determining whether a particular pair or date is available. [Live currency catalogue](https://api.frankfurter.dev/v1/currencies)
- Rates are reference values. Expense booking will use the decimal-string rate and record the actual effective date in the Stage 5 transaction.

## Shared HTTP behavior

`PublicApiModule` uses `@nestjs/axios` 12.0.2 and Axios 1.22.0. `PublicApiHttpService` permits requests only to the fixed HTTPS origins for the four integrations, encodes query parameters and disables HTTP redirects. `HTTP_TIMEOUT_MS` controls request timeout (10 seconds by default), and `HTTP_MAX_RETRIES` controls bounded retries (two by default). Connection failures, rate limits and server errors are retried with a short bounded delay. Unsupported inputs return HTTP 400 errors in the domain service, malformed upstream responses return 502 and exhausted transient failures return 503. The messages include the provider name while protecting raw upstream details.

## Live verification — 2026-12-19

The compiled NestJS services were invoked through their normal dependency-injection entry points against live provider endpoints:

| Check | Result |
|---|---|
| Tokyo geocoding | Five candidates; Tokyo, Japan resolved to `Asia/Tokyo`. |
| Tokyo forecast | Two local dates (December 19–20) with complete daily data. |
| Japanese national holidays | Cross-year window December 31–January 3 returned New Year's Day, January 1, 2027, from Nager.Date v4. |
| Latest USD/JPY | `161.5`, effective December 18, 2026. |
| Historical JPY/USD | `0.0068872`, requested January 6, 2024; effective January 5, 2024. |
| Same-currency conversion | Rate `1` calculated locally. |
| Unsupported country, unsupported currency pair, forecast outside horizon | Each produced a controlled HTTP 400 error. |

These rates and forecasts are snapshots of the verification requests. The service performs fresh lookups when requested.
