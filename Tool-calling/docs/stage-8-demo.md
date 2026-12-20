# Stage 8 — End-to-end verification and demo

Travel Companion is a backend MVP. A natural-language conversation can resolve destinations, look up weather, national holidays and exchange rates, create owned trips, and record converted expenses in PostgreSQL. Swagger is the interactive client for the demo.

## 1. Start the project

Prerequisites are Node.js 22 LTS (tested with 22.20.0), npm, Docker Desktop with the Linux engine, PostgreSQL via Docker Compose, and a DeepSeek API key. Copy `.env.example` to `.env` if needed, choose a local database password and JWT secret, and configure `DATABASE_URL`, `TEST_DATABASE_URL` and `DEEPSEEK_API_KEY`. The [local development guide](local-development.md) includes the exact test database setup and migration commands.

From the project root:

```powershell
npm ci
docker compose up -d --wait
npx prisma migrate deploy
npx prisma generate
npm run start:dev
```

Open [Swagger UI](http://localhost:3000/docs) or [OpenAPI JSON](http://localhost:3000/docs-json). The protected REST routes use JWT bearer authentication.

## 2. Authenticate in Swagger

1. Expand `POST /auth/register`, choose **Try it out**, enter an email and a unique password, and execute the request. Expect HTTP 201.
2. Expand `POST /auth/login` and use the same credentials. Expect HTTP 200 and an access token.
3. Select **Authorize** at the top of Swagger, paste the access token into the bearer field and apply the credentials.
4. Verify `GET /users/me` returns your account with HTTP 200.
5. Execute `POST /conversations` and copy the returned conversation UUID.

Use `POST /conversations/{id}/messages` for each prompt below. Enter the conversation UUID, a unique `Idempotency-Key` for each new message, and a JSON body with a `content` property. A successful response includes the final `reply`, `sources`, and summarized `toolTrace` alongside the persisted IDs.

## 3. Run the travel workflow

The following dates reproduce the December 20, 2026 demonstration. For later runs, substitute a forecast date within the next 16 days, a trip window around that date and an expense date on or before today in Tokyo.

### A. Discover Tokyo and check external data

Idempotency key: `tokyo-plan-1`

```json
{
  "content": "Find Tokyo, Japan. Search Tokyo for its coordinates, get the weather forecast for 2026-12-21, Japanese national public holidays from 2027-01-01 to 2027-01-03, and the latest USD to JPY reference rate. Tell me the value of 100 USD in JPY, naming the providers and effective dates."
}
```

Expect successful traces for `search_destinations`, `get_weather_forecast`, `get_public_holidays` and `get_exchange_rate`, with Open-Meteo, Nager.Date and Frankfurter sources.

### B. Save the trip

Idempotency key: `tokyo-save-1`

```json
{
  "content": "Create a trip named Tokyo demo in Tokyo, Japan, using the resolved coordinates and Asia/Tokyo timezone from the previous result, from 2026-12-19 to 2026-12-24, with a budget of exactly 1500 USD."
}
```

Expect a successful `create_trip` trace. Execute `GET /trips`, copy the new trip UUID and check `GET /trips/{id}` for dates, coordinates and the USD 1,500.00 budget.

### C. Record a historical expense

Idempotency key: `tokyo-expense-1`

```json
{
  "content": "Record an expense on my Tokyo demo trip for exactly 12000 JPY, category FOOD, description Dinner, expense date 2026-12-19. Then get the trip summary and tell me the converted USD amount, effective FX date and remaining budget."
}
```

Expect successful `record_expense` and `get_trip_summary` traces and a Frankfurter source. Check `GET /trips/{id}/expenses` for the original amount, converted amount, stored rate and its effective date. Check `GET /trips/{id}/summary` for the updated budget. Sending the exact message with the same idempotency key returns the same response and does not create another expense.

### D. Combine private data and live APIs

Idempotency key: `tokyo-combined-1`

```json
{
  "content": "Look up my Tokyo demo trip and its remaining budget. Use its saved coordinates to get the weather forecast for 2026-12-21 and retrieve the latest USD to JPY reference exchange rate. Summarize all of them together."
}
```

Expect owner-scoped trip and summary tools plus fresh forecast and exchange-rate calls. The assistant may first list trips to resolve the trip ID.

### E. Restart and continue the conversation

Stop the application with Ctrl+C, then run `npm run start:dev` again with the same local database. Authenticate again if the JWT expired. The trip, expenses and summary remain available at their REST routes. Retrieve `GET /conversations/{id}/messages` to view the ordered conversation history and execution summaries.

With the same conversation UUID, send a new message asking for the recorded spending and remaining budget on the same trip. Reuse the original expense key and content to verify completed replay.

## 4. Repeatable automated live demo

Create and migrate the dedicated `travel_companion_test` database using the [local development instructions](local-development.md#verification). Confirm `DEEPSEEK_API_KEY` and `TEST_DATABASE_URL` are configured. Run:

```powershell
npm run build
node scripts/live-demo.cjs
```

The script starts the compiled application on a temporary loopback port, verifies Swagger and runs the real authenticated HTTP journey. It calculates the local Tokyo dates automatically, uses real DeepSeek and public providers, verifies the persisted tool results and monetary arithmetic, restarts the app, and checks the subsequent conversation and completed retry. It creates two random temporary accounts in the dedicated test database and deletes their associated expenses, trips, conversations and users on completion. It checks public responses, selected stored trace fields and captured application logs for fixture credentials and internal fields. Actual DeepSeek calls incur model usage and require network access.

## 5. Observed live results

Verification date: 2026-12-20 UTC. Values below are snapshots, and fresh requests will reflect current provider data.

| Check | Observed result |
|---|---|
| Swagger registration, login and bearer profile | HTTP 201, 200 and 200 through the browser UI |
| Tokyo geocoding | Latitude 35.6895, longitude 139.69171, Asia/Tokyo |
| Forecast for 2026-12-21 | Minimum 1.1 °C, maximum 5.9 °C, precipitation probability 100% |
| Japan holidays | New Year's Day, 2027-01-01 |
| USD to JPY reference rate | 161.5 JPY per USD, effective 2026-12-18; USD 100 = JPY 16,150 |
| Saved trip | Tokyo, 2026-12-19 through 2026-12-24, USD 1,500.00 budget |
| Recorded expense | JPY 12,000 on 2026-12-19 |
| Historical JPY to USD rate | 0.0061919 USD per JPY, effective 2026-12-18 |
| Converted expense and remaining budget | USD 74.30 spent, USD 1,425.70 remaining |
| Combined request | Successful get_trip, get_trip_summary, get_weather_forecast and get_exchange_rate |
| Restart and replay | 26 persisted messages, one expense, same stored summary and assistant response; new follow-up successfully retrieved the summary |
| Access isolation | Invalid JWT returned 401; cross-user trip and conversation read/submission returned 404 |
| Fixture cleanup | Zero remaining Stage 8 temporary accounts |

Live provider source records were retrieved between 01:22:22 and 01:22:32 UTC in the first run. The final repeatable script passed again at 01:27 UTC and verified the final assistant replies contained the accurate USD conversion, remaining budget and effective FX dates. [Open-Meteo geocoding](https://geocoding-api.open-meteo.com/v1/search?name=Tokyo) · [Open-Meteo forecast](https://api.open-meteo.com/v1/forecast) · [Nager.Date Japan 2027](https://nagerholidays.com/api/v4/Holidays/JP/2027) · [Frankfurter historical JPY/USD](https://api.frankfurter.dev/v1/2026-12-19?base=JPY&symbols=USD)

### Boundary and failure verification

| Scenario | Result / verification method |
|---|---|
| Ambiguous location | Live Springfield geocoding returned five distinct candidates and flagged ambiguity |
| Invalid dates and unsupported currencies | Live application service probes returned controlled HTTP 400 errors |
| Weather outside forecast horizon | Real Open-Meteo request for 60 days ahead returned a controlled HTTP 400 |
| Provider timeout and rate limits | Deterministic Axios timeout and 429 unit tests verify retry bounds and safe upstream failures |
| Optional provider failure | Assistant E2E simulates unavailable weather while a successful destination lookup remains in the final response and sources |
| Missing historical FX | Existing PostgreSQL E2E proves no expense is inserted after FX failure |
| Concurrent duplicate writes | PostgreSQL E2E proves concurrent REST writes and normalized retries yield one logical row |
| Unauthorized access | Live cross-user checks and deterministic authentication, trip, expense and conversation E2E tests |
| Malformed or mismatched call IDs | Assistant E2E rejects duplicate model IDs before invoking tools, retries the failed turn, and unit tests reject missing, duplicate or mismatched stored results |
| Tool limits and invalid arguments | Assistant E2E enforces the final-only pass, unknown tools and strict arguments |
| Secrets and internal fields | Live response, trace and log checks plus conversation redaction and authentication tests |

## 6. Versions and limitations

- Selected model: DeepSeek `deepseek-flash` in non-thinking mode, using LangChain DeepSeek 1.1.31, LangChain Core 1.5.6 and Zod 4.6.7. Model replies and tool selection can vary across live runs.
- NestJS 12.7.3, Prisma 7.10.1, PostgreSQL 17 and Node.js 22.20.0 form the backend stack. The current runtime uses the native `NodeAdapter`.
- Open-Meteo geocoding and forecast v1, Nager.Date holidays v4, and Frankfurter reference exchange rates v1 are the verified public contracts. Open-Meteo free access is intended for non-commercial use and forecasts are limited to the supported horizon. Holidays describe nationwide public holidays; local attractions may follow separate schedules. Frankfurter rates are reference values and can use an earlier business day. Provider references and terms are recorded in the [Stage 4 guide](stage-4-public-apis.md).
- Write authorization uses a conservative English command check. Phrase a trip or expense write explicitly and supply its essential inputs. A new turn gets a new idempotency key; repeated identical operations within one turn reuse their durable operation key.
- A live DeepSeek key is required for chat. The deterministic tests use test doubles for the model and provider errors, so they do not depend on external service uptime.
- After an interrupted expense write is recovered, the stored conversion and effective rate date remain available. The original source retrieval timestamp may not be available.


## 7. Final project verification

| Command | Result |
|---|---|
| npm run build | Passed |
| npm run lint | Passed |
| npm run test | 98 tests across 18 suites passed |
| npm run test:e2e | 25 tests across 5 suites passed with the dedicated local PostgreSQL test database |
| node scripts/live-demo.cjs | Passed twice against real DeepSeek and all three public API providers |
| Swagger browser walkthrough | Register, login, bearer authorization and protected profile verified |

The existing Prisma schema and migration remain applicable, so schema-dependent client regeneration was unnecessary for Stage 8. The application and provider integrations are verified for the local backend MVP.
