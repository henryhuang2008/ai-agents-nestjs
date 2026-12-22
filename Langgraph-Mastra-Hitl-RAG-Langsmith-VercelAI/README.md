# Vulnerability Copilot

A TypeScript backend MVP for investigating CVEs against a synthetic company inventory. NestJS serves the REST API and runs a LangGraph investigation with human review. A separate NestJS worker uses Mastra workflows to ingest NVD, CISA KEV, and internal documents. The Vercel AI SDK calls Qwen Bailian for embeddings and DeepSeek for structured remediation drafts. PostgreSQL hybrid search combines vector and keyword evidence. PostgreSQL also stores graph checkpoints, Redis carries ingestion jobs, and optional LangSmith tracing links the runs.

## Requirements and setup

- Node.js 22.22 or later, npm, Docker Desktop with the Linux engine
- A Bailian API key and OpenAI-compatible embedding endpoint for live indexing or search
- A DeepSeek API key for live proposal drafting; a LangSmith key only for cloud traces

From the repository root:

```powershell
Copy-Item .env.example .env
# Edit .env: set a unique JWT_SECRET (at least 32 characters) and provider keys as needed.
npm install
docker compose up -d --wait
npm run db:generate --workspace @copilot/shared
npm run db:migrate --workspace @copilot/shared
npm run build
npm run db:seed --workspace @copilot/shared
```

The seed prints a temporary password for `analyst@example.local`, `reviewer@example.local`, and `admin@example.local` unless `SEED_PASSWORD` is set. It also imports four synthetic assets from [`sample-data/assets.json`](sample-data/assets.json). Keep `.env` and passwords local.

Run the API and worker in separate terminals:

```powershell
npm run start:backend
npm run start:ingestion
```

Check [health](http://localhost:3000/health) and open [Swagger](http://localhost:3000/docs). The worker can also be run only when needed. `npm run ingest` enqueues a manual job; the worker performs it in the background. Set `INGESTION_SCHEDULE_ENABLED=true` to register daily public source syncs.

## Ingest and investigate

```powershell
npm run ingest -- --source file --path sample-data/log4j-runbook.md
npm run ingest -- --source nvd --limit 1
npm run ingest -- --source cisa-kev --limit 1
```

Each command prints an ingestion job ID. Use `GET /ingestion/jobs/{id}` in Swagger to inspect progress after logging in. The NVD loader syncs recently modified records; it does not target a specific CVE. Public and file jobs are idempotent for unchanged documents.

In Swagger, sign in with `POST /auth/login`, authorize with the returned bearer token, and use:

1. `GET /assets` to inspect the seeded inventory.
2. `POST /knowledge/search` with `{"query":"CVE-2021-44228 Log4j runbook rollback","source":"file","limit":5}` to inspect indexed evidence.
3. `POST /investigations` with `{"cveId":"CVE-2021-44228"}`. The response contains the investigation ID, evidence, risk, and a proposal when drafting succeeds.
4. Sign in as a reviewer or admin. Send `POST /investigations/{id}/decisions` with `{"action":"APPROVE","proposalVersion":1}` using the exact current version. `REVISE` and `REJECT` require a nonempty `comment`.
5. Check `GET /remediation-tasks` and `GET /investigations/{id}/audit-events` after approval.

A live investigation can use public APIs, one Qwen query embedding, and a DeepSeek request. Review decisions resume the PostgreSQL graph checkpoint; revision can make another DeepSeek request. Automated tests use fixtures and make no provider calls.

## Verify and evaluate

Create a separate migrated `copilot_test` database once, then run:

```powershell
docker compose exec -T postgres psql -U copilot -d postgres -c "CREATE DATABASE copilot_test"
$env:DATABASE_URL='postgresql://copilot:copilot@localhost:5432/copilot_test'
npm run db:migrate --workspace @copilot/shared
Remove-Item Env:DATABASE_URL
$env:TEST_DATABASE_URL='postgresql://copilot:copilot@localhost:5432/copilot_test'
npm run test
npm run test:e2e
npm run eval:local
npm run lint
npm run build
```

The database creation command is needed only once. The Stage 7 evaluation writes [`reports/stage-7-evaluation.json`](reports/stage-7-evaluation.json). It uses scripted model responses. Live DeepSeek testing is opt-in and persistently capped at **10 real requests**; see the [Stage 8 verification guide](docs/stage-8-verification.md) before enabling it.

## More detail

- [Local development and ingestion](docs/local-development.md)
- [Human review and restart recovery](docs/stage-6-human-review.md)
- [Tracing and evaluation](docs/stage-7-observability.md)
- [Stage 8 verification, API errors, and recovery](docs/stage-8-verification.md)
- [Architecture and MVP criteria](docs/project-plan.md)
