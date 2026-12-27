# Local development

## Requirements

- Node.js 22.22 or later and npm 10 or later
- Docker Desktop with the Linux engine

## Start the foundation

From the repository root:

```powershell
Copy-Item .env.example .env
npm install
docker compose up -d --wait
npm run build
npm run lint
npm run test
```

Create a unique `JWT_SECRET` value of at least 32 characters in the local `.env` file before starting the Stage 2 backend. Set `SEED_PASSWORD` if you want a stable local password for the seeded accounts. If it is empty, the seed command prints a generated temporary password.

Apply the database schema and load the synthetic inventory:

```powershell
npm run db:generate --workspace @copilot/shared
npm run db:migrate --workspace @copilot/shared
npm run build
npm run db:seed --workspace @copilot/shared
```

The seed creates `analyst@example.local`, `reviewer@example.local` and `admin@example.local`. Passwords are stored as bcrypt hashes. The inventory includes a confirmed vulnerable Log4j version, an unknown version, a patched version and a web asset without Log4j.

The local database uses PostgreSQL 17 with pgvector support on port 5432. Redis listens on port 6379. The Docker Compose health checks wait for both services to become ready. The example credentials are for local development.

Run the API and worker in separate terminals:

```powershell
npm run start:backend
npm run start:ingestion
```

The API health check is at [http://localhost:3000/health](http://localhost:3000/health). It returns `{"status":"ok"}` after PostgreSQL and Redis respond. Swagger UI is at [http://localhost:3000/docs](http://localhost:3000/docs). If either dependency is unavailable, the health endpoint returns HTTP 503.

Submit a Stage 1 queue check from a third terminal:

```powershell
npm run ingest -- --check
```

The command prints a BullMQ job ID. The worker completes this named foundation check with result `{"status":"ready"}`.

## Ingest documents

Set `BAILIAN_API_KEY` in `.env` before indexing. Use the Bailian OpenAI-compatible embedding endpoint for `BAILIAN_BASE_URL`, for example `https://dashscope.aliyuncs.com/compatible-mode/v1` for the international endpoint. The `/api/v1` native endpoint is incompatible with the OpenAI-style embeddings client. Keep `BAILIAN_EMBEDDING_DIMENSIONS=1024` to match the pgvector schema.

With the worker running in a separate terminal, queue a small batch or a local file:

```powershell
npm run ingest -- --source nvd --limit 1
npm run ingest -- --source cisa-kev --limit 1
npm run ingest -- --source file --path sample-data/security-policy.md
```

The `ingest` command prints the durable ingestion job UUID. Local file paths resolve from the repository root. Sample internal files also include `sample-data/log4j-runbook.md` and `sample-data/incident-guidance.md`. The worker fetches, normalizes and chunks documents through Mastra workflow steps, batches Qwen embeddings through the Vercel AI SDK, and publishes a version only after all its chunks are stored. An unchanged document is skipped without another embedding request.

Authenticated REST clients can use `POST /ingestion/jobs` with `{"source":"nvd","limit":1}` or `{"source":"cisa-kev","limit":1}`, then poll `GET /ingestion/jobs/{id}`. `POST /documents` accepts `{"filename":"policy.md","contentBase64":"..."}` and returns a `jobId`; `GET /documents` lists only active indexed versions. The upload endpoint accepts Markdown, text and PDF up to 10 MiB. The API writes the file under `DOCUMENT_STORAGE_DIR` (default `../storage/uploads` from the backend workspace), and the queue carries its file path. The backend and worker must share that directory. Swagger at `/docs` describes the DTOs and responses.

Set `INGESTION_SCHEDULE_ENABLED=true` to register daily NVD (02:00) and CISA KEV (03:00) syncs in the worker's local timezone. Leave it `false` for manual-only operation. The recurring jobs are registered with BullMQ on worker startup.

Manual and scheduled jobs have three attempts with exponential backoff starting at two seconds. Each attempt updates the PostgreSQL ingestion job status and counts. If a document fails, its previous active version stays searchable and the source cursor does not advance. After retries are exhausted, resubmit the same CLI command or REST request to create a new job; deduplication skips documents already published in a prior attempt. Queued jobs survive a worker restart in Redis. Check the `error` and `failed` fields of `GET /ingestion/jobs/{id}` to diagnose failures. A missing Bailian key or incorrect endpoint fails indexing; configure `.env` and resubmit.

## Search indexed knowledge

Authenticate with `POST /auth/login`, then send a bearer token to `POST /knowledge/search`:

```json
{
  "query": "CVE-2021-44228 log4j remediation",
  "limit": 5,
  "source": "file"
}
```

The response is a list of active evidence chunks with text, source URL, document and version IDs, page, and hybrid rank details. Optional `type` and `cveId` fields narrow the search. Each request uses one Qwen query embedding; no DeepSeek request is made. See [stage-4-retrieval.md](stage-4-retrieval.md) for ranking, filters, and the fixture relevance baseline.

## Investigate a CVE

With the API running, authenticate at `POST /auth/login`, then call `POST /investigations` with a bearer token:

```json
{ "cveId": "CVE-2021-44228" }
```

The response includes the investigation ID and status. `GET /investigations/{id}` returns the collected evidence, asset findings, risk, and proposal. This request can make public API calls, one Qwen query embedding, and one DeepSeek draft request. `GITHUB_TOKEN` is optional in `.env` and can improve GitHub API rate limits. The automated tests replace provider calls with fixtures. See [stage-5-investigation.md](stage-5-investigation.md) for the evidence and risk rules.

## Review a proposal

When an investigation returns `AWAITING_REVIEW`, inspect its latest `proposal.version` and use a reviewer or admin token to send `POST /investigations/{id}/decisions` with an exact version and an `APPROVE`, `REVISE`, or `REJECT` action. Revision and rejection require a `comment`. A revision requests another DeepSeek draft and returns a new `AWAITING_REVIEW` proposal version. Approval creates one internal task available at `GET /remediation-tasks`. Decision history is at `GET /investigations/{id}/audit-events`. The graph's PostgreSQL checkpoint allows a decision after the backend restarts. See [stage-6-human-review.md](stage-6-human-review.md) for request bodies, authorization, conflicts, and recovery.

To inspect local services:

```powershell
docker compose ps
docker compose exec -T postgres psql -U copilot -d copilot -c "SELECT 1"
docker compose exec -T redis redis-cli ping
```

The shared readiness check also verifies a PostgreSQL query and Redis PING. The pgvector image makes the `vector` extension available.

## Configuration

The backend, worker and `ingest` command load `.env` through NestJS ConfigModule. The `ingest` command loads the queue and database providers needed to create durable ingestion jobs.

DeepSeek, Bailian and LangSmith keys can remain empty through Stage 1. Real provider checks in later stages will use keys supplied locally through `.env`. Keep the cumulative DeepSeek testing limit of 10 requests.

Provider adapters are configured through `DEEPSEEK_*` and `BAILIAN_*` variables. Unit tests use fake clients. The optional `npm run test:live:deepseek --workspace @copilot/backend` command requires `LIVE_DEEPSEEK_TEST=1` and a real DeepSeek key. It reserves one request in PostgreSQL before dispatch, and the persistent counter stops requests at 10. Stage 3 ingestion makes no DeepSeek requests.

Database backed tests use a separate PostgreSQL database. Create it and apply the same migration, then set `TEST_DATABASE_URL` for the test command. Other unit tests run without this variable.
