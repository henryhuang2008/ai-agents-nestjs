# Stage 7: traces and scripted evaluation

## Tracing

Set `LANGSMITH_TRACING=true`, `LANGSMITH_API_KEY`, and `LANGSMITH_PROJECT` in `.env` to send traces. The backend uses the `<project>-api` project and the ingestion worker uses `<project>-ingestion`. Tracing is optional. The application sends sanitized manual spans and does not include prompts, retrieved text, or model outputs in trace metadata. Keep `LANGSMITH_HIDE_INPUTS=true` and `LANGSMITH_HIDE_OUTPUTS=true` for any transitive LangGraph tracing.

For a regional LangSmith workspace, set `LANGSMITH_ENDPOINT` to its **API** host, such as `https://apac.api.smith.langchain.com` for APAC. The `apac.smith.langchain.com` web UI host is not an API endpoint. Organization scoped keys also require `LANGSMITH_WORKSPACE_ID` (the workspace UUID). A 403 on a read-only project lookup usually indicates a key, region, or workspace mismatch.

Trace metadata includes investigation and thread IDs for graph runs, ingestion job IDs for workflow steps, source and tool names, status, model and provider names, and document, chunk, and result counts. Retrieval result IDs appear only as short SHA-256 fingerprints. The shared telemetry client removes unapproved metadata keys and hides inputs and outputs. It also redacts error text. Tool outcome spans show found, missing, or error; ingestion spans measure load, parse, metadata, chunk, embed, and persist durations. Provider spans identify DeepSeek and Bailian calls without their payloads.

In LangSmith, filter the API project by `investigationId` or `threadId`. Filter the ingestion project by `jobId`. Open the parent run to compare child tool, retrieval, provider, and workflow step timings. A failed span has `status=failed`; a public source that returned no record has a separate `tool.outcome` span with `status=missing`.

## Local evaluation

The versioned fixture set is [`backend/evaluation/dataset.v1.json`](../backend/evaluation/dataset.v1.json). It uses the synthetic inventory and the Log4j runbook and security policy in `sample-data`. Retrieval fixtures specify vector and keyword rankings so reciprocal rank fusion can be evaluated without an embedding request. Workflow fixtures use scripted DeepSeek responses and fixture public sources. They cover approval, revision and approval, rejection, missing evidence, and invalid citations. The workflow runner executes the real LangGraph and review persistence against the migrated `copilot_test` database, then removes its records and checkpoints.

Start the local database and set `TEST_DATABASE_URL`, then build and run:

```powershell
docker compose up -d --wait
$env:TEST_DATABASE_URL='postgresql://copilot:copilot@localhost:5432/copilot_test'
npm run build
npm run eval:local
```

The runner writes [`reports/stage-7-evaluation.json`](../reports/stage-7-evaluation.json) with each deterministic check. It makes **zero DeepSeek or Bailian requests**. Check `passed` for the overall outcome and compare case results between revisions. The retrieval check measures recall at two over fixed candidate lists; it does not measure live semantic relevance or provider quality. The workflow checks inspect selected tools, calculated risk, citation rejection, interrupt, final status, proposal count, task count, audit count, and scripted model call count.

Set `LANGSMITH_EVAL_PUBLISH=true` with `LANGSMITH_API_KEY` to create a versioned LangSmith dataset and publish sanitized evaluation runs to `<project>-evaluation`. Only case IDs, check names, and pass/fail values are sent. Keep publishing disabled for local runs. A LangSmith key is needed only for cloud traces or publishing; local evaluation requires no provider keys.
