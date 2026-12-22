# Implementation checklist

Project: AI Vulnerability Management Copilot

See [docs/project-plan.md](docs/project-plan.md) for the architecture, workflow diagrams, planned API contracts, data model and completion criteria.

Stages 0–8 record the original implementation. Stage 9 records the current Mastra and Vercel AI SDK stack and supersedes the earlier LlamaIndex and direct LangChain provider choices.

## Planning

- [x] Select the vulnerability management use case and confirm the backend-first MVP.
- [x] Confirm TypeScript, NestJS, LangGraph.js, Mastra Workflows, Vercel AI SDK, LangSmith, DeepSeek and Qwen Bailian. The original LlamaIndex/LangChain selection was replaced in Stage 9.
- [x] Design ingestion as an independent NestJS application using BullMQ, manual CLI execution and scheduled jobs.
- [x] Agree on PostgreSQL/pgvector, Redis, Docker Compose and npm workspaces.
- [x] Defer the frontend until the backend is functional.
- [x] Set a cumulative limit of 10 real DeepSeek requests during testing.

## Stage 0 — Dependency and integration verification

**Goal:** Confirm framework compatibility before writing the application.

- [x] Check Node.js, npm, TypeScript and NestJS version compatibility.
- [x] Confirm NestJS core packages and the NodeAdapter version against the repository guidelines.
- [x] Identify the LlamaIndex TypeScript Workflows package, event model, step registration and workflow execution API. A typed workflow compiled and ran; the package is deprecated as recorded in docs/stage-0-compatibility.md.
- [x] Verify how to run LlamaIndex Workflows from a standalone NestJS application context.
- [x] Verify the LangGraph.js state graph, typed state, parallel branches, interrupts, resume commands and PostgreSQL checkpoint provider.
- [x] Verify LangChain.js integration with the configured DeepSeek model and its structured-output capabilities.
- [x] Verify Qwen Bailian embedding model availability, regional endpoint, supported dimensions and request batch limits.
- [x] Confirm OpenAI-compatible provider client configuration and how to disable automatic DeepSeek retries.
- [x] Confirm compatibility of the NestJS BullMQ integration and BullMQ job scheduling, retry and progress APIs.
- [x] Confirm PostgreSQL/pgvector and Prisma compatibility, including vector columns and parameterized similarity queries.
- [x] Verify LangSmith tracing for LangGraph and LangChain plus manual instrumentation of ingestion steps.
- [x] Record provider requirements and verified package versions without making live DeepSeek requests.

**Exit criteria:** A compatible TypeScript dependency set and provider configuration are documented. Any integration gap affecting mandatory technologies is resolved before implementation begins.

**Status:** Complete. See docs/stage-0-compatibility.md for verified APIs, provider settings and the LlamaIndex Workflows deprecation note.

## Stage 1 — Monorepo and infrastructure foundation

**Goal:** Start the independent API and ingestion applications locally.

### Workspaces

- [x] Initialize the root npm workspace and package scripts.
- [x] Scaffold the NestJS application under `backend/`.
- [x] Scaffold a separate NestJS application under `ingestion/` with standalone worker and CLI entry points.
- [x] Configure the worker and CLI modules using NestJS application contexts, ensuring the CLI starts only the providers required to submit jobs.
- [x] Create the `packages/shared/` workspace for database access, job contracts and common types. Prisma domain access follows in Stage 2.
- [x] Configure compatible TypeScript builds, linting, Jest and workspace development scripts.
- [x] Provide separate start commands for the NestJS backend and ingestion worker.

### Local infrastructure

- [x] Add Docker Compose services for PostgreSQL with pgvector enabled and Redis.
- [x] Configure persistent local volumes and dependency health checks.
- [x] Configure application settings using validated environment configuration.
- [x] Provide an `.env.example` with placeholder DeepSeek, Bailian and LangSmith configuration.
- [x] Configure NestJS global validation, framework error handling and Swagger UI.
- [x] Implement the backend health endpoint and worker startup dependency checks.
- [x] Set up the queue connection and a basic job contract shared between the applications.

### Verification

- [x] Build both workspaces and run linting.
- [x] Start the database and Redis and verify connectivity.
- [x] Verify the backend health endpoint and Swagger UI.
- [x] Start and stop the ingestion worker independently.

**Exit criteria:** Both applications compile and run independently against local PostgreSQL and Redis.

**Status:** Complete. The local database and Redis containers passed health checks, the API returned HTTP 200 from `/health` and `/docs`, and a CLI submitted BullMQ foundation job completed in the separate worker. See docs/local-development.md.

## Stage 2 — Data model and AI provider integrations

**Goal:** Establish the persistent data contracts and reusable provider interfaces.

### Database and application identity

- [x] Draft the Prisma schema and migration plan and obtain approval before creating or modifying the schema, as required by AGENTS.md. The Stage 2 request authorized this planned work.
- [x] Set up the shared Prisma client and database module.
- [x] Define user/role, asset, installed software, source and source synchronization records.
- [x] Define ingestion job, document, document version and chunk records.
- [x] Enable pgvector with the selected 1024-dimensional Qwen embedding schema and HNSW index.
- [x] Define investigation, proposal, approval, remediation task and audit event records.
- [x] Establish uniqueness constraints for source document identities, document versions and approved remediation tasks.
- [x] Generate Prisma client and implement the initial migration and seed commands.
- [x] Create a synthetic asset inventory with production and development environments, criticality, known software versions and incomplete inventory cases.
- [x] Prepare seeded analyst, reviewer and admin accounts with secure password hashing.
- [x] Implement JWT login and role guards.
- [x] Implement asset list and inventory import APIs with validated DTOs.

### Provider clients

- [x] Implement the DeepSeek chat model adapter using LangChain with environment-selected model and endpoint.
- [x] Define a structured remediation draft schema and provider error handling.
- [x] Implement the shared Qwen Bailian embedding adapter for document batches and individual queries.
- [x] Validate embedding dimensions, batch result counts and vector values before storage.
- [x] Configure provider timeouts, zero automatic retries and safe error reporting.
- [x] Implement fake provider clients for unit and integration tests.
- [x] Add the opt-in real DeepSeek test runner and PostgreSQL request counter with a hard limit of 10.
- [x] Reserve a DeepSeek test request before dispatch, including failed attempts, and route opt-in live tests through the counter.

### Verification

- [x] Apply the initial migration to local development and isolated test databases.
- [x] Test asset imports, JWT validation and reviewer permissions.
- [x] Test structured output parsing, Qwen batch response validation and provider failure handling using fixtures.
- [x] Verify the live request limiter using a fake transport, including exhaustion and persistence across database client instances.

**Exit criteria:** The shared database layer and AI integration boundaries work, and normal automated tests require no real model credentials.

**Status:** Complete. The local database has four sample assets and three hashed user accounts. The full suite passes 10 tests, including API E2E tests. No live model requests were made. See docs/stage-2-implementation.md.

## Stage 3 — LlamaIndex document ingestion

**Goal:** Ingest public and internal documents using the independent LlamaIndex Workflows application.

### Sources and parsing

- [x] Implement NVD synchronization with pagination, modification timestamps and incremental source progress.
- [x] Implement CISA KEV catalog synchronization with stable vulnerability identifiers.
- [x] Implement loaders for local Markdown/text and PDF files.
- [x] Implement document upload storage accessible to the backend and worker. Queue document references instead of large raw files.
- [x] Normalize source metadata and preserve original source URL, document title, CVE ID, timestamps and page information where present.
- [x] Create sample security policies, remediation runbooks and incident guidance documents.

### LlamaIndex Workflows

- [x] Define typed start, load, parse, metadata, chunk, embed, persist and completion events.
- [x] Implement source loading and document normalization workflow steps.
- [x] Implement content-hash deduplication and document version tracking.
- [x] Implement chunking with configurable size and overlap and stable chunk identifiers.
- [x] Implement Qwen embedding batches with bounded concurrency and reuse for unchanged content.
- [x] Implement vector persistence and document-version publication after all chunks are stored successfully.
- [x] Preserve the previous active version if an update fails.
- [x] Return processing counts and per-document error summaries.
- [x] Persist successful source synchronization progress and make partial failures retryable.

### Queue and ingestion interfaces

- [x] Define BullMQ job payloads and validate them before processing.
- [x] Implement an injectable NestJS LlamaIndex workflow service with loader, parser, embedding and database dependencies.
- [x] Connect the NestJS BullMQ processor to the LlamaIndex ingestion workflow service.
- [x] Configure bounded retries, backoff, worker concurrency and progress reporting.
- [x] Store durable ingestion job status in PostgreSQL.
- [x] Implement manual CLI commands for NVD, CISA KEV and file ingestion.
- [x] Implement the REST ingestion job creation and status endpoints.
- [x] Implement document upload and indexed document listing endpoints.
- [x] Implement configurable recurring BullMQ synchronization for NVD and CISA.
- [x] Document and verify retry or resubmit behaviour for failed jobs.

### Verification

- [x] Test public source parsing using recorded responses and pagination fixtures.
- [x] Test manual CLI and REST-triggered jobs against the same queue.
- [x] Test scheduled synchronization using a controlled schedule.
- [x] Test duplicate ingestion, changed documents, partial failure, retry and job restart.
- [x] Verify that retrieval can identify fully published versions and that failed updates preserve the previous index.
- [x] Perform a small real public API connectivity check and a minimal batched Qwen indexing smoke test when credentials are available.

**Exit criteria:** Ingestion runs with a separate worker, accepts jobs through CLI, REST and the scheduler, indexes document versions using Qwen, and safely handles retries and repeated imports.

**Status:** Complete. Build, lint and 19 tests passed, including five REST E2E tests. Live one-record NVD and CISA jobs and a Markdown job completed with Qwen embeddings; an unchanged file was skipped after a worker restart. A missing-file job exhausted three retries with a durable error. See docs/local-development.md. No DeepSeek requests were made.

## Stage 4 — LangChain retrieval and RAG

**Goal:** Retrieve relevant, traceable knowledge independently of the investigation graph.

- [x] Implement parameterized pgvector similarity queries in the shared database layer.
- [x] Implement keyword retrieval for CVEs, package names and document terms.
- [x] Implement Reciprocal Rank Fusion (RRF) for hybrid ranking and configurable result limits.
- [x] Add filters for document source, type, vulnerability identifier and active version.
- [x] Implement a LangChain-compatible retriever using the shared Qwen adapter.
- [x] Return evidence identifiers, text, source URLs, titles, version and page metadata.
- [x] Implement the knowledge search REST endpoint with Swagger request and response examples.
- [x] Verify embedding compatibility between document indexing and query embedding.
- [x] Create fixture queries and expected retrieved documents.
- [x] Test exact CVE lookup, semantic search, filtering, empty results and superseded document exclusion.
- [x] Evaluate baseline top-k retrieval relevance and determine whether an optional dedicated reranker is justified.

**Exit criteria:** A LangChain retrieval request and its REST endpoint return relevant evidence with reproducible source and version information.

**Status:** Complete. Build, lint and 25 tests passed, including seven REST E2E tests. Three fixture queries returned the expected document at rank 1, and one live Qwen query retrieved the Stage 3 security policy from pgvector. No DeepSeek requests were made. See docs/stage-4-retrieval.md.

## Stage 5 — LangGraph investigation agent

**Goal:** Complete the evidence collection and remediation proposal workflow.

### Tool integrations

- [x] Implement typed LangChain tools for NVD details and CISA KEV lookup.
- [x] Implement the FIRST EPSS score lookup with score date.
- [x] Implement GitHub advisory lookup for relevant software ecosystems and versions.
- [x] Implement the company inventory query tool and version matching for supported ecosystems.
- [x] Implement the internal knowledge retrieval tool.
- [x] Centralize public API timeout, rate-limit and failure handling.
- [x] Include tool errors and source freshness in collected evidence.

### Investigation graph

- [x] Define typed LangGraph state for the request, evidence, assets, findings, risk, proposal and errors.
- [x] Validate the investigation request and CVE format.
- [x] Implement parallel nodes for public intelligence, inventory lookup and internal RAG.
- [x] Consolidate evidence and determine confirmed, potentially affected or unaffected assets.
- [x] Define documented deterministic risk priority rules for CVSS, known exploitation, EPSS and asset exposure.
- [x] Build the DeepSeek prompt and structured remediation proposal output schema.
- [x] Implement proposal and citation validation against available evidence and asset IDs.
- [x] Add conditional handling for missing evidence, tool failures and incomplete proposals.
- [x] Bound any graph revision or model retry loop to avoid unexpected inference costs.
- [x] Persist investigation status and evidence for API queries.
- [x] Implement the investigation start and detail endpoints.
- [x] Document the supported LangGraph development visualizer/Studio workflow if compatible with the graph setup.

### Verification

- [x] Test tool input/output contracts with fixtures.
- [x] Test confirmed, potential, unaffected and unknown inventory cases.
- [x] Test unavailable APIs, stale evidence and missing documents.
- [x] Test risk classifications and structured remediation plan validation.
- [x] Run a complete investigation using scripted DeepSeek responses.

**Exit criteria:** The LangGraph agent creates a reviewable remediation proposal with valid evidence citations and reproducible asset-impact findings.

**Status:** Complete. Build, lint and 38 tests passed, including nine REST E2E tests. A complete graph run passed with a scripted DeepSeek response; no live DeepSeek requests were made. The Mermaid diagram command also ran. See docs/stage-5-investigation.md.

## Stage 6 — Human approval, durable state and remediation tasks

**Goal:** Pause and resume investigations safely through REST APIs.

- [x] Configure the PostgreSQL LangGraph checkpointer and assign durable investigation thread IDs.
- [x] Persist the reviewed proposal version before interrupting for human input.
- [x] Implement the reviewer decision endpoint with reviewer authorization and proposal-version validation.
- [x] Implement the approve path using LangGraph resume and idempotent remediation task creation.
- [x] Implement the revise path so reviewer feedback creates a new proposal for another approval.
- [x] Implement the reject path with a persisted rejection reason and closed investigation.
- [x] Implement transactional or uniquely constrained task creation to prevent duplicate approved actions.
- [x] Handle concurrent, stale, repeated and invalid decisions.
- [x] Persist reviewer identities, timestamps, decisions and proposal version in the audit history.
- [x] Implement remediation task listing and investigation audit endpoints.
- [x] Document manual approve, revise and reject requests in Swagger.

### Verification

- [x] Test that an investigation pauses with an awaiting-approval status.
- [x] Restart the backend and resume the same investigation using its persistent thread ID.
- [x] Test approval followed by one remediation task and a complete audit history.
- [x] Test revision followed by another human approval.
- [x] Test rejection and verify zero task creation.
- [x] Test duplicate/concurrent decisions, stale proposals and unauthorized reviewers.
- [x] Confirm interrupted and retried operations remain consistent.

**Exit criteria:** Human decisions perform the expected action through the API, graph state survives restart, and one approved proposal produces exactly one remediation task.

**Status:** Complete. Build, lint and 42 tests passed, including 13 REST E2E tests. The PostgreSQL checkpoint survived a backend restart; approve, revise, reject, stale, repeated, concurrent and unauthorized decisions were verified with scripted providers. The local graph command initialized the development checkpointer. No live DeepSeek requests were made. See docs/stage-6-human-review.md.

## Stage 7 — LangSmith tracing and evaluation

**Goal:** Observe the system and measure workflow correctness.

- [x] Configure LangSmith project names, optional tracing and credential redaction.
- [x] Integrate LangGraph and LangChain traces.
- [x] Instrument LlamaIndex ingestion workflow steps and their durations.
- [x] Associate runs with ingestion job IDs, investigation IDs and graph thread IDs.
- [x] Capture retrieval results, tool outcomes, provider usage and errors with safe trace metadata.
- [x] Create a versioned evaluation dataset from the synthetic inventory and internal documents.
- [x] Add deterministic retrieval relevance and citation validation evaluators.
- [x] Add evaluators for tool selection, risk classification and approval gating.
- [x] Add workflow evaluations for missing evidence, revision, rejection and resume.
- [x] Run the dataset with scripted model responses and publish results to LangSmith when configured.
- [x] Document how to inspect traces and compare evaluation results.

**Exit criteria:** Ingestion and investigation traces are inspectable and the evaluation dataset can be run repeatedly without consuming live DeepSeek requests by default.

**Status:** Complete. The scripted dataset passed 45 checks across 7 cases using the migrated test database; 33 unit tests, 13 REST E2E tests, build and lint passed. No live DeepSeek or Bailian requests were made. LangSmith publishing is implemented but was not sent because no LangSmith key was configured. See docs/stage-7-observability.md and reports/stage-7-evaluation.json.

## Stage 8 — End-to-end verification and documentation

**Goal:** Demonstrate the complete backend MVP from a clean local environment.

### Automated verification

- [x] Run Prisma generation and migrations as appropriate, backend and ingestion builds, linting, relevant unit tests, and REST/database-backed E2E tests.
- [x] Verify the full lifecycle using fixture-backed source clients, Qwen embeddings and scripted LLM responses.
- [x] Verify that the independent ingestion worker survives retry and restart scenarios.
- [x] Verify API authorization, approval persistence, task uniqueness and audit consistency.
- [x] Execute deterministic LangSmith evaluations and record their outcomes.

### Controlled live smoke testing

- [x] Review the remaining cumulative DeepSeek request count before any live test.
- [x] Verify the DeepSeek connection and structured output within the remaining allowance (suggested maximum 2 requests).
- [x] Ingest a small real NVD/CISA sample and an internal document using batched Qwen embeddings.
- [x] Perform one real evidence-backed LangGraph investigation (suggested maximum 6 DeepSeek requests).
- [ ] Pause the graph, approve the reviewed proposal and confirm the remediation task and LangSmith trace. Approval and task verified; trace writes accepted by APAC, dashboard inspection pending sign-in/browser access.
- [x] Reserve any remaining requests for essential diagnosis or verification (suggested maximum 2).
- [x] Report actual cumulative DeepSeek requests and Qwen usage, along with any unavailable or skipped integrations.

### Documentation and demonstration

- [x] Write the root README with setup, configuration, build, local infrastructure and run commands.
- [x] Document the manual CLI, REST ingestion and scheduled ingestion workflows.
- [x] Document the full Swagger investigation and human-review walkthrough.
- [x] Document sample data, migrations, evaluation commands and model request budget enforcement.
- [x] Document API error responses and graph/worker recovery procedures.
- [x] Review the delivered implementation against the MVP criteria in the project plan.

**Exit criteria:** A developer can run the independent ingestion and backend applications, create a searchable knowledge base, investigate a vulnerability, approve a remediation proposal and inspect a LangSmith trace. The total real DeepSeek calls across all testing must be 10 or fewer.

**Status:** All automated, live provider, ingestion, approval, and documentation checks passed. 50 tests, 14 REST E2E tests, 45 evaluation checks, build and lint passed. The cumulative DeepSeek counter is 3 of 10. Six Qwen embedding requests were observed in Stage 8; earlier Qwen calls were not persistently counted. APAC LangSmith trace writes flushed without errors, but dashboard inspection remains pending because the tracing key lacks read scope and browser access was unavailable. See docs/stage-8-verification.md and reports/stage-8-verification.json.

## Stage 9 — Mastra and Vercel AI SDK migration

**Goal:** Replace LlamaIndex Workflows ingestion and direct LangChain model integrations while preserving the API, RAG, LangGraph review, and live request budget.

### Dependency and architecture changes

- [x] Replace `@llamaindex/workflow` with Mastra in the separate ingestion workspace.
- [x] Replace direct LangChain model and embedding dependencies with AI SDK 6 and the OpenAI-compatible provider.
- [x] Keep LangGraph and PostgreSQL checkpointing for investigation and human review.
- [x] Remove unused LangChain tool and retriever wrappers; let graph nodes call typed services directly.
- [x] Keep manual LangSmith spans for ingestion, retrieval, provider, and investigation operations.
- [x] Update the supported Node version and verify a clean production dependency audit.

### Ingestion and provider behavior

- [x] Implement Mastra load, parse, metadata, chunk, embed, and persist steps in `ingestion/`.
- [x] Preserve content-hash skips, ten-text embedding batches, per-document failure isolation, atomic version publication, cursor rules, and job progress.
- [x] Use AI SDK structured output for DeepSeek and AI SDK embeddings for Qwen Bailian.
- [x] Validate AI SDK request paths, schema output, and embedding dimensions with mocked HTTP responses.
- [x] Keep fixture and scripted model paths for automated tests; make zero live LLM requests during migration.

### Verification and documentation

- [x] Run the standalone Mastra workflow compatibility check.
- [x] Build all workspaces and run lint.
- [x] Run database and Redis backed lifecycle, worker recovery, REST, and evaluation checks on the migrated stack.
- [x] Update the project plan, README, local development guide, and affected stage notes.

**Exit criteria:** The independent worker indexes documents through Mastra, DeepSeek and Bailian use the Vercel AI SDK, and the existing lifecycle passes regression tests without increasing the live DeepSeek count.

**Status:** Complete. The Mastra compatibility check, build and lint passed. The full fixture suite passed 51 tests across 23 suites, including worker recovery; the dedicated REST E2E suite passed 14 tests. The deterministic evaluation passed 45 checks across 7 cases. Mocked HTTP tests verified the AI SDK provider request and response contracts. Production dependency audit reported zero vulnerabilities; the full audit reports 18 moderate advisories in Jest development dependencies. No live DeepSeek or Bailian requests were made during this migration, so the previously recorded DeepSeek count remains 3 of 10. Local tests ran on Node 22.20; install Node 22.22 or later to meet the declared engine requirement.

## DeepSeek live testing budget

| Category | Suggested maximum |
| --- | ---: |
| Provider connectivity and structured output | 2 |
| Complete live investigation | 6 |
| Essential contingency | 2 |
| **Total testing limit** | **10** |

The categories can share the remaining allowance. The cumulative counter counts every real attempt, including retries and LLM-based evaluation. Keep regular automated tests fixture-backed and minimize Qwen embedding requests separately through small batches and caching.

## Deferred until after the backend MVP

- [ ] Next.js analyst dashboard and review UI.
- [ ] External Jira or ServiceNow remediation ticket integrations.
- [ ] Additional public vulnerability datasets and advanced risk analytics.
