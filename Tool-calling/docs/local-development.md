# Local development

Stages 1–8 provide the NestJS application foundation, Swagger, PostgreSQL 17, the Prisma schema, account registration, JWT login, protected profile access, public API integration services, trip/expense domain routes and conversation history. Message submission and DeepSeek tool orchestration are available.

## Prerequisites

- Node.js 22 LTS (22.12.0 or newer within major 22) and npm
- Docker Desktop running the Linux container engine, with Docker Compose

The application uses NestJS 12.7.3 with `NodeAdapter` from `@nestjs/platform-node`. Development and production startup both select the adapter explicitly; the HTTP E2E tests and live demo use the same adapter.

## Environment setup

Create a local `.env` from `.env.example` if it does not already exist:

```powershell
Copy-Item .env.example .env
```

Choose a local PostgreSQL password, put it in `POSTGRES_PASSWORD`, `DATABASE_URL` and `TEST_DATABASE_URL`, and choose a random JWT secret of at least 32 characters. URL-encode any special characters in the database password when building the connection URLs. Keep `.env` private. The default HTTP port is 3000 and PostgreSQL is exposed only on loopback port 5432. If PostgreSQL's host port is changed, update the port in both database URLs too.

`DEEPSEEK_MODEL` defaults to `deepseek-flash`. Set `DEEPSEEK_API_KEY` through the local environment or `.env` to use the live assistant.

## Start the database and application

From the project directory, run:

```powershell
npm ci
docker compose up -d --wait
npx prisma migrate deploy
npx prisma generate
npm run start:dev
```

Open [Swagger UI](http://localhost:3000/docs) or the [OpenAPI JSON](http://localhost:3000/docs-json). The API document contains the authentication routes, user profile route and bearer security configuration. Feature routes will appear as their modules are implemented.

To run the compiled production entry point, use `npm run build` followed by `npm run start:prod`. The compiled application files are located under `dist/src/`.

## Authenticate through Swagger

1. Execute `POST /auth/register` with an email and a password of at least eight characters and no more than 72 UTF-8 bytes. The response includes the new account's safe profile and default `USER` role.
2. Execute `POST /auth/login` with the same credentials. Copy the `accessToken` value from the response.
3. Select **Authorize** in Swagger and enter the token value in the bearer field. Swagger supplies the `Bearer` prefix on requests.
4. Execute `GET /users/me` to retrieve the current user's profile. The endpoint uses the authenticated identity from the token and current database account.

The default access token lifetime is 15 minutes and is configured through `JWT_EXPIRES_IN` in `.env`. Sign in again for a new token after it expires. User passwords are hashed with bcrypt, and sensitive credentials stay in the authentication service.

## Public API services

The public API services cache validated responses in memory through NestJS `cache-manager`. Repeated lookups retain the original provider retrieval timestamp. The cache holds up to 1,000 entries per API process.

| Lookup | Time to live |
| --- | --- |
| Destination search | 24 hours |
| Weather forecast | 10 minutes |
| Public holidays | 24 hours |
| Latest and same-day exchange rates | 15 minutes |
| Historical exchange rates | 24 hours |

`PublicApiModule` owns the store registration. To switch to a shared Redis cache, wire a Keyv Redis store through `CacheModule.registerAsync()` in `src/public-api/public-api.module.ts` and load its connection settings through `ConfigService`. The public API services share the same cache interface, keys and expiration policies across stores.

The destination, forecast, holiday and currency services are registered in the app and use the HTTP timeout and retry settings in `.env`. They require no public-provider API key. The [Stage 4 integration guide](stage-4-public-apis.md) documents their contracts, usage terms, source metadata and live verification results. The expense creation service uses the currency provider for historical conversion. The AI function tools call these services.

## Create trips and expenses through Swagger

After authorizing with a JWT, create a trip using `POST /trips` and a stable `Idempotency-Key` header. Save the returned trip ID. Use `POST /trips/{id}/expenses` with a separate stable key to record a spending item, then retrieve its budget summary via `GET /trips/{id}/summary`. The [Stage 5 REST API guide](stage-5-domain-apis.md) provides the request bodies and pagination details.

## Create conversations through Swagger

After authorizing with a JWT, call `POST /conversations` to create a conversation and save its returned ID. Use `GET /conversations/{id}/messages` to view owned conversation history. The [Stage 6 conversation guide](stage-6-conversations.md) documents the storage operations, execution traces and message submission DTOs for conversation and trace storage. To run the assistant, call `POST /conversations/{id}/messages` with the JWT, a unique `Idempotency-Key` header and a JSON body such as `{"content":"Find Tokyo and check the latest USD to JPY reference rate."}`. See the [Stage 7 assistant guide](stage-7-assistant.md) for all tools, safeguards and retry behavior.

To view the PostgreSQL service status and query the local database:

```powershell
docker compose ps
docker compose exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -c "SELECT current_database(), current_user;"'
```

To stop the database when finished, run `docker compose stop`. Its data remains in the named volume.

## Prisma workflow

Prisma uses `prisma.config.ts` and the local `DATABASE_URL`. The generated client lives under `prisma/generated/prisma` and is rebuilt with `npx prisma generate` after cloning or changing the schema. To confirm migrations are applied or browse local development data:

```powershell
npx prisma migrate status
npx prisma studio
```

Use `npx prisma migrate dev --create-only --name <migration_name>` to create a proposed migration, review the SQL, and apply approved migrations to the local database with `npx prisma migrate deploy`. The initial migration contains PostgreSQL check constraints for money, dates, coordinate ranges, codes and message integrity.

## Optional development seed

Generate a bcrypt hash from a password you choose (Python with the `bcrypt` package is one option). The password is entered interactively and is never written to the fixture SQL:

```powershell
python -c "import bcrypt,getpass; print(bcrypt.hashpw(getpass.getpass('Demo password: ').encode(),bcrypt.gensalt(rounds=12)).decode())"
docker compose exec postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1'
```

In the interactive `psql` session, paste the following fixture. It prompts for the bcrypt hash. Use it only on the local development database. Rerunning keeps the existing demo user and fixture rows rather than resetting their data. Rates and dates in the fixture are illustrative.

```sql
\prompt 'Paste demo bcrypt password hash: ' demo_hash
SELECT :'demo_hash' ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$' AS valid_hash \gset
\if :valid_hash
BEGIN;
INSERT INTO "User" ("email", "passwordHash", "updatedAt")
VALUES ('demo@travel-companion.invalid', :'demo_hash', now())
ON CONFLICT ("email") DO NOTHING;

INSERT INTO "Trip" ("userId", "name", "city", "countryCode", "latitude",
  "longitude", "timezone", "startDate", "endDate", "budgetAmount",
  "budgetCurrency", "idempotencyKey", "requestHash", "updatedAt")
SELECT "id", 'Demo Tokyo trip', 'Tokyo', 'JP', 35.6762, 139.6503,
  'Asia/Tokyo', DATE '2027-04-15', DATE '2027-04-20', 1500,
  'USD', 'seed-tokyo', encode(sha256(convert_to('seed-tokyo', 'UTF8')), 'hex'), now()
FROM "User" WHERE "email" = 'demo@travel-companion.invalid'
ON CONFLICT ("userId", "idempotencyKey") DO NOTHING;

INSERT INTO "Expense" ("tripId", "category", "description", "amount", "currency",
  "expenseDate", "convertedAmount", "convertedCurrency", "fxRate", "fxRateDate",
  "idempotencyKey", "requestHash", "updatedAt")
SELECT t."id", 'FOOD', 'Illustrative dinner', 12000, 'JPY', DATE '2027-04-16',
  78, 'USD', 0.0065, DATE '2027-04-16', 'seed-dinner',
  encode(sha256(convert_to('seed-dinner', 'UTF8')), 'hex'), now()
FROM "Trip" t JOIN "User" u ON t."userId" = u."id"
WHERE u."email" = 'demo@travel-companion.invalid' AND t."idempotencyKey" = 'seed-tokyo'
ON CONFLICT ("tripId", "idempotencyKey") DO NOTHING;
COMMIT;
\else
\echo 'Invalid bcrypt hash. No seed data inserted.'
\endif
```

Exit `psql` with `\q`. The fixture expects a demo budget of USD 1,500 with an initial converted expense of USD 78. The demo account can sign in using the password chosen when generating its hash.

## Verification

The trip, expense, conversation and assistant E2E tests use the dedicated local `travel_companion_test` database. Set `TEST_DATABASE_URL` in `.env` with that database name. To create it on the running development server and apply the existing migration, execute the following once:

```powershell
$createTestDb = @'
SELECT 'CREATE DATABASE "travel_companion_test"' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'travel_companion_test') \gexec
'@
$createTestDb | docker compose exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 -f -'

$previousDbUrl = $env:DATABASE_URL
try {
  $env:DATABASE_URL = (Get-Content .env | Where-Object { $_ -match '^TEST_DATABASE_URL=' } | Select-Object -First 1) -replace '^TEST_DATABASE_URL=', ''
  npx prisma migrate deploy
} finally {
  if ($null -eq $previousDbUrl) { Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue }
  else { $env:DATABASE_URL = $previousDbUrl }
}
```

Run the same migration deploy against the test database after approving future schema changes. If `TEST_DATABASE_URL` is unset, the database-backed E2E suite is skipped; unit and other E2E tests remain available.

```powershell
npm run build
npm run lint
npm run test
npm run test:e2e
```

Unit tests and authentication/Swagger E2E tests mock Prisma. Trip, expense, conversation and assistant E2E tests use isolated fixture records in the dedicated test database. The domain and assistant tests use deterministic provider or model doubles for scenarios that require them. NestJS 12 ships ES modules, so the test scripts run Jest with Node's `--experimental-vm-modules` flag for ESM support. Node may print its VM Modules experimental warning during the tests.



## Complete live demo

Use the [Stage 8 Swagger walkthrough and verified Tokyo demo](stage-8-demo.md) to exercise the complete project. With the dedicated test database migrated and a DeepSeek key configured, the following runs the automated live workflow with temporary fixture accounts.

```powershell
npm run build
node scripts/live-demo.cjs
```
