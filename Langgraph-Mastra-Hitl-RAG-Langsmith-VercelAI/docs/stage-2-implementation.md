# Stage 2 implementation

This records the original Stage 2 implementation. Stage 9 replaced the provider adapters with Vercel AI SDK 6 and the ingestion workflow with Mastra; see [the current plan](project-plan.md#stage-9-migration-scope).

## Database and sample inventory

The shared Prisma schema is in `packages/shared/prisma/schema.prisma`. The initial SQL migration enables pgvector, creates the domain tables and adds a 1024-dimensional HNSW cosine index on document chunks. A partial unique index allows one active version per document. The development and test databases have the same migration applied.

The local seed creates four assets from `sample-data/assets.json`. They cover a vulnerable Log4j version, a patched version, an unknown installed version and a web asset without Log4j. Three user roles are available through `analyst@example.local`, `reviewer@example.local` and `admin@example.local`. The seed stores bcrypt password hashes. Set `SEED_PASSWORD` in the local `.env` to choose their password. [Local development guide](local-development.md)

The NestJS backend uses a global Prisma module and the PostgreSQL driver adapter required by Prisma 7. Domain writes for asset imports run inside a transaction. The shared workspace exposes Prisma client construction for the ingestion application.

## API

| Route | Access | Result |
| --- | --- | --- |
| `POST /auth/login` | Public | JWT and user ID, email and role |
| `GET /assets` | Authenticated | Assets with installed software |
| `POST /assets/import` | Admin | Upsert the supplied inventory transactionally |

Login and import requests use validated DTOs. JWT guards look up the current user in PostgreSQL, and role guards restrict imports. Swagger documents the routes and response types at `/docs`. The API test verifies invalid credentials, missing and invalid tokens, analyst and reviewer restrictions, invalid import data and an imported asset with an unknown software version.

## Provider adapters and testing budget

The current DeepSeek adapter uses AI SDK `generateText` with the configured model and base URL, a 30-second timeout, zero automatic retries and a structured remediation draft schema. The Qwen Bailian adapter uses AI SDK `embed` and `embedMany`, batches at most 10 texts per provider request, and validates the number, dimension and finiteness of returned vectors. Backend query embeddings enforce the schema's 1024 dimensions.

Unit tests pass fake clients into both adapters. The optional live DeepSeek smoke command is `npm run test:live:deepseek --workspace @copilot/backend`. It requires `LIVE_DEEPSEEK_TEST=1` and local credentials. Its PostgreSQL counter reserves one request before dispatch and rejects any request after the cumulative count reaches 10. Failed requests remain counted. Fake transport tests verify the limit and persistence across database client instances. **No live DeepSeek or Qwen calls were made in Stage 2.**

## Verification

- `npm run build` passed.
- `npm run lint` passed.
- `npm run test` passed 10 tests across five suites with `TEST_DATABASE_URL` set to the migrated test database.
- `npm run test:e2e` passed three API tests.
- Prisma reported that the development schema is up to date.
- The production dependency audit reported zero vulnerabilities. The full audit still reports moderate advisories in development tooling.

Stage 3 used the existing source, ingestion job, document version and chunk tables. The separate NestJS worker now runs the Mastra workflow and AI SDK Bailian adapter.
