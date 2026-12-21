# Stage 8 verification and operating guide

## Reproducible checks

The full lifecycle E2E test ingests the sample Log4j runbook through LlamaIndex Workflows with a scripted Qwen embedding response, retrieves the stored chunk through the REST API, starts a LangGraph investigation with fixture public sources and a scripted DeepSeek draft, and checks that only a reviewer can approve it. It asserts one remediation task and one audit event. The worker recovery test uses real Redis and PostgreSQL: the first attempt fails, the worker stops, a replacement worker processes the delayed retry, and the same durable job completes.

Use the migrated `copilot_test` database and run `npm run test:e2e` and `npm run test -- ingestion/src/worker-recovery.spec.ts`. `npm run eval:local` runs seven deterministic retrieval and graph cases; compare the `passed` and per-check values in `reports/stage-7-evaluation.json` after changes. These commands make no real DeepSeek or Bailian requests.

## Controlled provider checks

The development database's `LiveModelBudget` row named `deepseek-live-tests` starts at zero and is incremented before every opt-in DeepSeek smoke request. The adapter disables SDK retries. Read the persisted count before any live run:

```powershell
docker compose exec -T postgres psql -U copilot -d copilot -Atc 'SELECT COALESCE((SELECT "used" FROM "LiveModelBudget" WHERE "key"=''deepseek-live-tests''),0)'
```

Set `DEEPSEEK_API_KEY` and `LIVE_DEEPSEEK_TEST=1` in `.env` before the optional `npm run test:live:deepseek --workspace @copilot/backend`. That command reserves and makes **one** real request. With `LIVE_DEEPSEEK_TEST=1`, the API also reserves before each graph draft or revision. Both paths share the persistent 10-request cap, including failed attempts. Keep `LANGSMITH_TRACING=false` unless `LANGSMITH_API_KEY` is configured.

For a small Bailian check, ingest one internal file and one record from each public source with the worker running:

```powershell
npm run ingest -- --source file --path sample-data/log4j-runbook.md
npm run ingest -- --source nvd --limit 1
npm run ingest -- --source cisa-kev --limit 1
```

Wait for each job to reach `COMPLETED` at `GET /ingestion/jobs/{id}`. Search the runbook through `POST /knowledge/search`; this makes one additional Qwen query embedding request. The public loaders choose recent NVD or KEV records, so those records can differ from the Log4j CVE used in the investigation demo. Keep job limits small to control Qwen requests.

## Swagger walkthrough

Open `http://localhost:3000/docs` with the backend running. `POST /auth/login` accepts the seeded email and password; use the returned `accessToken` as a bearer token for protected routes. The analyst can list assets, enqueue ingestion, upload a document, search knowledge, create an investigation, and read its result. Only a reviewer or admin can send a review decision. The decision body must contain the current proposal version. `APPROVE` creates exactly one internal task; `REVISE` needs a comment and drafts another version; `REJECT` needs a comment and creates no task. Use `GET /investigations/{id}/audit-events` to inspect review history. The graph's checkpoint allows review after a backend restart.

## API errors and recovery

| Condition | Result and action |
| --- | --- |
| Missing or invalid bearer token | HTTP 401. Log in again and authorize Swagger. |
| Analyst attempts a reviewer or admin action | HTTP 403. Use an account with the required role. |
| Invalid CVE, DTO field, source, file, or missing review comment | HTTP 400. Correct the request body. |
| Unknown investigation or ingestion job ID | HTTP 404. Check the UUID returned by creation. |
| Stale proposal version or repeated review decision | HTTP 409. Fetch the latest investigation and use its current version only if still awaiting review. |
| PostgreSQL or Redis unavailable | `GET /health` returns HTTP 503. Check `docker compose ps` and restart the local services. |
| Ingestion job failed | `GET /ingestion/jobs/{id}` shows `FAILED` and an error. Correct the source, file, or Bailian settings and enqueue a new job. A previously active document version stays searchable. |
| Investigation returned `FAILED` | Read `GET /investigations/{id}` findings and evidence errors. Fix provider configuration or missing evidence, then create a new investigation. |

Redis retains queued jobs across a worker restart. BullMQ retries failed ingestion jobs up to three times with exponential backoff. An unchanged document is skipped after a successful retry or resubmission. PostgreSQL stores graph checkpoints; restart the backend, fetch the pending investigation, and submit the current review version. Repeated or concurrent decisions are rejected, preserving a single approved task and audit sequence.

## Stage 8 evidence and limits

On this workspace, Prisma generation and both migrations completed with no pending migrations. The API returned `{"status":"ok"}` and Swagger HTTP 200. The fixture full lifecycle and worker retry/restart tests passed. Live ingestion completed for one NVD record, one CISA KEV record, and `sample-data/log4j-runbook.md`; each indexed one chunk. One live Bailian query embedding returned the runbook as the top hybrid search result. Two more query embeddings supported the live graph runs. Stage 8 used six observed Qwen embedding requests: three ingestion batches and three queries. Earlier stages also used Qwen, but no persistent Qwen request counter existed then, so the all-stage cumulative Qwen total is unknown.

One DeepSeek structured-output smoke request succeeded. Two more requests produced live `CVE-2021-44228` investigations with CRITICAL, citation-validated proposals. The reviewer approved version 1 in both, creating exactly one remediation task and one audit event per investigation. The persisted DeepSeek test count is **3 of 10**.

LangSmith trace uploads to the default US endpoint received HTTP 403. The workspace's APAC web URL returned HTML rather than API JSON, so the local `.env` was corrected to `LANGSMITH_ENDPOINT=https://apac.api.smith.langchain.com`. A content-free trace flushed successfully there; the second live investigation and an unchanged-file ingestion reported no trace upload errors. The ingestion job completed with `skipped=1` and made no new embedding request. The configured tracing key cannot read projects through the API (`projects:read` is denied), the in-app browser requires sign-in, and access to the existing Chrome session was not approved. Thus write delivery is verified, but the dashboard view remains unverified. In the APAC LangSmith UI, filter `<LANGSMITH_PROJECT>-api` by `investigationId=5720e3ac-8036-488b-999c-6b6221c89d62`, and `<LANGSMITH_PROJECT>-ingestion` by `jobId=5c7aa5d2-c51a-4293-bc9c-282cac4a4b69`.

Against the project plan's MVP criteria, local infrastructure, independent ingestion, Qwen indexing, asset inventory, hybrid RAG, live DeepSeek graph drafting, review persistence, task uniqueness, audit history, deterministic evaluation, and LangSmith trace write delivery are verified. Dashboard inspection remains the final manual check.
