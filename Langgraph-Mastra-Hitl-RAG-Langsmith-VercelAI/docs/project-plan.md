# AI Vulnerability Management Copilot

## 1. Project overview

Build a backend-first TypeScript application that helps enterprise security teams investigate software vulnerabilities, assess their impact on company assets, retrieve internal remediation guidance, and approve remediation tasks.

A representative investigation starts with a CVE identifier, such as CVE-2021-44228. The system retrieves security intelligence, checks the company asset inventory, searches internal security documentation, generates an evidence-backed remediation plan with DeepSeek, and waits for a human decision. An approved plan creates a remediation task in the application and records an audit event.

The MVP uses a simulated company inventory and internal security documents alongside real public vulnerability data. Swagger UI and CLI commands provide the first user interfaces. A frontend is deferred until the backend lifecycle is working.

## 2. Technology stack

| Technology | Role |
| --- | --- |
| TypeScript and Node.js | Runtime for the backend, ingestion worker, and shared packages |
| npm workspaces | Monorepo dependency and script management |
| NestJS | REST API application and independent ingestion worker/CLI application, feature modules, dependency injection, configuration, DTO validation and Swagger |
| Mastra Workflows | Typed RAG ingestion steps in the separate NestJS worker |
| LangGraph.js | Stateful investigation, conditional routing, human approval and resume |
| Vercel AI SDK | DeepSeek structured output and Qwen Bailian embeddings through OpenAI-compatible providers |
| DeepSeek | Investigation reasoning and remediation plan generation |
| Qwen Bailian | Document and query embeddings |
| PostgreSQL and pgvector | Domain data, audit history, document metadata, embeddings and graph checkpoints |
| Prisma | Domain database access, schema management and migrations |
| BullMQ and Redis | Ingestion job queue, worker retries, job progress and scheduled synchronization through the NestJS BullMQ integration |
| LangSmith | Agent traces, evaluation datasets and evaluation results |
| Docker Compose | Local PostgreSQL/pgvector and Redis infrastructure |
| Jest and Supertest | Unit, integration and REST API testing |

The implementation uses Mastra 1.91, AI SDK 6, the OpenAI-compatible provider 2, LangGraph.js, and NestJS 12. Node.js 22.22 or later is recommended by the installed Mastra dependency tree.

## 3. Repository structure

```text
.
├── backend/
│   └── src/
│       ├── agents/
│       ├── assets/
│       ├── auth/
│       ├── ingestion-jobs/
│       ├── investigations/
│       ├── llm/
│       ├── retrieval/
│       ├── tools/
│       ├── approvals/
│       ├── remediation/
│       └── observability/
├── ingestion/
│   └── src/
│       ├── workflows/
│       ├── loaders/
│       ├── parsers/
│       ├── chunking/
│       ├── embeddings/
│       ├── workers/
│       └── ingest.ts
├── packages/
│   └── shared/
│       ├── database/
│       ├── schemas/
│       └── types/
├── evaluations/
├── sample-data/
├── docs/
├── docker-compose.yml
├── package.json
├── .env.example
└── todo.md
```

The backend and ingestion application are separate NestJS applications in their own npm workspaces and run as separate processes. The backend owns investigation APIs, application-level authorization, approvals and remediation. The ingestion application owns the BullMQ consumer, source synchronization, document processing and vector indexing.

The ingestion worker and CLI use standalone NestJS application contexts (`NestFactory.createApplicationContext`). The worker registers BullMQ processors and scheduling providers. The CLI loads only the providers needed to submit jobs and closes its application context on completion. Mastra runs a typed load, parse, metadata, chunk, embed and persist workflow inside an injectable ingestion service, using NestJS providers for loaders, embeddings and database access. The backend exposes the HTTP API for ingestion requests and job status.

The shared workspace contains database access, job payload contracts and cross-application types. A single database schema and migration history keep the ingestion and backend data contracts compatible.

## 4. System architecture

```mermaid
flowchart LR
    Analyst["Analyst using Swagger"] --> API["NestJS backend"]
    CLI["Manual ingest command"] --> Queue["BullMQ / Redis"]
    Schedule["Scheduled synchronization"] --> Queue
    API --> Queue
    Queue --> Worker["NestJS ingestion worker"]
    Worker --> WF["Mastra Workflows"]
    Sources["Public APIs and internal documents"] --> WF
    WF --> Qwen["Qwen Bailian embeddings"]
    Qwen --> DB[("PostgreSQL + pgvector")]
    API --> Graph["LangGraph.js"]
    Graph --> Tools["Public and inventory services"]
    Graph --> Retrieval["Hybrid knowledge service"]
    Retrieval --> DB
    Retrieval --> Qwen
    Tools --> Sources
    Graph --> DeepSeek
    Graph --> Checkpoints[("PostgreSQL checkpoints")]
    Graph --> Approval{"Human decision"}
    Approval -->|Approve| Task["Remediation task"]
    Approval -->|Revise| Graph
    Approval -->|Reject| Audit["Audit history"]
    Task --> DB
    Audit --> DB
    Graph -. Trace .-> LangSmith
    WF -. Trace .-> LangSmith
```

## 5. Data sources

| Source | Usage |
| --- | --- |
| [NIST NVD vulnerability API](https://nvd.nist.gov/developers/vulnerabilities) | Ingest CVE descriptions, scores, references and modification dates. Fetch current details during investigations. |
| [CISA KEV catalog](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) | Synchronize known exploited vulnerabilities and check exploitation status. |
| [FIRST EPSS API](https://www.first.org/epss/api) | Fetch exploitation probability with the score date. |
| [GitHub Advisory Database](https://github.com/advisories) | Retrieve ecosystem and vulnerable package version information when relevant. |
| Internal Markdown and text documents | Ingest security policies, remediation runbooks and incident procedures. |
| Internal PDFs | Parse text and retain page provenance for report citations. |
| Company asset inventory | Import a synthetic inventory with environments, owners, business criticality, software and versions. |

Use the NVD and CISA sources for the first ingestion milestone. EPSS and GitHub advisories provide investigation tools and additional intelligence. Record the source URL, external identifier, publication or update time when available, and retrieval time.

Public API clients will use timeouts, rate-aware pagination and bounded retries. When an external service is unavailable, preserve already indexed knowledge and explicitly report the freshness and availability of evidence.

The [public-apis repository](https://github.com/public-apis/public-apis) is available for finding additional sources if the project needs them.

## 6. Separate RAG ingestion application

### Entry points

| Entry point | Behaviour |
| --- | --- |
| `npm run ingest -- --source nvd` | Manually submit an NVD synchronization job and report its ID. |
| `npm run ingest -- --source cisa-kev` | Manually submit a CISA synchronization job. |
| `npm run ingest -- --source file --path <file>` | Manually import an approved local document. |
| `POST /ingestion/jobs` | Submit ingestion through the REST API. |
| `GET /ingestion/jobs/:id` | Retrieve status, progress, counts and safe error information. |
| BullMQ scheduler | Automatically submit recurring synchronization jobs at a configurable interval. |

The CLI, REST API and scheduler submit the same job contract to the same queue. The worker calls the same Mastra workflow for each trigger. The worker can be started independently on demand.

### Document ingestion workflow

```mermaid
flowchart TD
    Start["Start event"] --> Fetch["Fetch or load source"]
    Fetch --> Parse["Parse and normalize documents"]
    Parse --> Dedup{"New or changed content?"}
    Dedup -->|Unchanged| Skip["Record skipped document"]
    Dedup -->|New or changed| Metadata["Extract and validate metadata"]
    Metadata --> Chunk["Produce traceable chunks"]
    Chunk --> Embed["Batch Qwen embeddings"]
    Embed --> Persist["Persist version and vector index"]
    Persist --> Validate["Verify indexed document"]
    Validate --> Done["Return ingestion summary"]
    Skip --> Done
```

Implement typed Mastra workflow steps for load, parse, metadata, chunk, embed and persist. A NestJS BullMQ processor delegates execution to the injectable workflow service.

- Use a source-specific document identifier and content hash to detect unchanged documents.
- Track source synchronization watermarks and update them after successful processing.
- Keep chunk identifiers stable for an unchanged document version. Preserve source URLs, titles, page numbers where available, and source timestamps.
- Apply configurable concurrency and embedding batch sizes. Cache or reuse embeddings for unchanged content with the same embedding configuration.
- Publish a new document version to retrieval only after all required chunks are indexed. Preserve the previously searchable version if an update fails.
- Retry transient job failures with bounded BullMQ attempts. Failed jobs retain a summary and can be resubmitted without duplicating records.
- Persist ingestion status and final counts in PostgreSQL. Report fetched, inserted, updated, skipped and failed documents alongside job progress.

## 7. Retrieval and knowledge design

Use the same configurable Qwen Bailian model and embedding dimension for ingestion and query embeddings. Validate the chosen model and dimension against the pgvector schema.

The ingestion worker writes canonical document and chunk records through a shared data access contract. The backend searches the same records directly through the hybrid knowledge service.

Retrieval capabilities will include:

- Vector similarity search using pgvector.
- Keyword search for exact CVE identifiers, package names and policy terms.
- Hybrid ranking using Reciprocal Rank Fusion (RRF) to combine semantic and keyword result rankings.
- Metadata filters for document source, type, CVE identifier and active document version.
- Configurable top-k retrieval and stable evidence identifiers for citations.

Only successfully indexed document versions enter retrieval results. PostgreSQL asset inventory queries use structured software and version information directly. The investigation agent receives the retrieved evidence, source metadata and exact asset match results.

Evaluate the hybrid retrieval baseline before introducing a dedicated reranker. If evaluation shows insufficient top-k relevance, verify an available Bailian reranking model and optionally rescore a larger set of fused candidates before returning evidence to the agent.

## 8. Investigation and human approval

### LangGraph workflow

```mermaid
flowchart TD
    Start["Start investigation"] --> Validate["Validate CVE and request"]
    Validate --> Retrieve["Retrieve internal guidance"]
    Validate --> Intel["Collect public intelligence"]
    Validate --> Assets["Find potentially affected assets"]
    Retrieve --> Evidence["Consolidate evidence"]
    Intel --> Evidence
    Assets --> Evidence
    Evidence --> Risk["Assess asset exposure and priority"]
    Risk --> Draft["Draft remediation plan"]
    Draft --> Check["Validate structured plan and citations"]
    Check --> Review{"LangGraph interrupt: review plan"}
    Review -->|Approve| Execute["Create remediation task"]
    Review -->|Revise with feedback| Draft
    Review -->|Reject| Close["Record rejection"]
    Execute --> Report["Finalize investigation"]
    Close --> Report
```

LangGraph coordinates typed investigation state, parallel evidence collection, conditional routing, checkpointing, interrupts and resume. Its nodes call public API, inventory and knowledge services. DeepSeek generates structured findings and remediation proposals through the Vercel AI SDK.

The risk assessment combines known exploitation, severity, EPSS, asset criticality, environment and software-version matching. Deterministic policy rules establish priority where the evidence is sufficient. Missing software versions or stale evidence produce an unknown or potentially affected result. Keep the reasoning and supporting evidence in the investigation record.

The remediation proposal contains affected assets, findings, priority, recommended actions, verification steps and citations. Validation checks that its asset IDs, CVE IDs and citation IDs reference the available evidence. Missing or invalid citations must be corrected or flagged before review.

### Human-in-the-loop lifecycle

Use a PostgreSQL-backed LangGraph checkpointer and an investigation-specific thread ID so a paused investigation can be resumed after a backend restart.

| Reviewer decision | Result |
| --- | --- |
| Approve | Resume the graph and create the internal remediation task for the reviewed proposal version. |
| Revise | Save reviewer feedback, generate a revised proposal and interrupt again for approval. |
| Reject | Save the reason and close the investigation. |

Store the reviewer identity, decision, comments, proposal version, timestamp and investigation ID in the audit history. Reject stale decisions for superseded proposals. Use an idempotent remediation task creation operation and guard concurrent decisions so retries and duplicate submissions cannot create multiple tasks.

The initial approved action creates an application-owned task with an assignee, priority, recommended changes and verification steps. External ticketing and automated infrastructure changes are outside the MVP.

## 9. Database design

| Entity | Purpose |
| --- | --- |
| User and role | Analyst identity and reviewer authorization. |
| Asset and installed software | Company inventory and version information. |
| Source and synchronization state | Source configuration and incremental sync progress. |
| Ingestion job | Job identity, trigger, status, timestamps and processing counts. |
| Document and document version | Document provenance, content hash and publication state. |
| Document chunk | Retrievable text, chunk metadata and pgvector embedding. |
| Investigation | Request, thread ID, status, evidence and risk findings. |
| Remediation proposal | Versioned structured draft awaiting a decision. |
| Approval decision | Reviewer, exact proposal version, decision and feedback. |
| Remediation task | Approved action, status, assignee and investigation reference. |
| Audit event | Append-only application events for traceability. |
| LangGraph checkpoint tables | Graph state managed by the selected PostgreSQL checkpointer. |

Use Prisma for domain records and migrations. Verify the supported pgvector strategy during foundation work. Where Prisma requires raw SQL for vector-specific types and search operators, encapsulate parameterized queries in the shared database layer.

Plan schema changes and follow the existing repository approval requirements before modifying `prisma/schema.prisma`. Keep graph checkpointer tables independent of the application domain tables. Use transactions and unique constraints for version publication and idempotent approved actions.

## 10. REST API and manual interaction

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Application and dependency readiness. |
| `POST /auth/login` | Authenticate a seeded analyst or reviewer. |
| `GET /assets` | List company assets. |
| `POST /assets/import` | Import a validated inventory dataset. |
| `POST /ingestion/jobs` | Submit source synchronization. |
| `GET /ingestion/jobs/:id` | Inspect an ingestion job. |
| `POST /documents` | Upload an internal document and enqueue ingestion. |
| `GET /documents` | Inspect indexed documents and versions. |
| `POST /knowledge/search` | Retrieve relevant chunks and evidence metadata. |
| `POST /investigations` | Start an investigation and return its identifier. |
| `GET /investigations/:id` | Read status, findings, evidence, proposal and approval state. |
| `POST /investigations/:id/decisions` | Approve, request a revision or reject a proposal. |
| `GET /remediation-tasks` | List created remediation tasks. |
| `GET /investigations/:id/audit-events` | Inspect the investigation's audit history. |

The final request and response DTOs will be defined during implementation. Use asynchronous statuses for ingestion and investigation operations, consistent error responses, and Swagger examples for the complete manual demonstration.

Protect application routes with JWT and role-based authorization using the repository NestJS guidelines. The reviewer decision endpoint verifies that the caller has approval permissions and that the proposal version is current. Validate uploaded documents and queue payloads at their entry points.

## 11. Observability and evaluation

Use configurable LangSmith projects for safe manual traces from the LangGraph investigation, provider calls and Mastra ingestion steps. Link related traces to job IDs, investigation IDs and thread IDs.

Capture node durations, tool usage, model calls, retrieval counts, evidence identifiers, workflow outcomes and errors. Configure trace redaction for credentials and sensitive document content. Support local execution when LangSmith tracing is disabled.

Build an evaluation dataset from synthetic enterprise scenarios, including a confirmed affected asset, an unaffected asset, an unknown version, missing external evidence, conflicting sources, revised approval and rejection.

Evaluate with deterministic checks wherever possible:

| Metric | Evaluation |
| --- | --- |
| Retrieval relevance | Expected document IDs appear in retrieved top-k results. |
| Citation validity | Every referenced ID exists in the retrieved evidence. |
| Factual grounding | Compare structured findings with fixture facts. |
| Tool selection | Expected public intelligence and inventory tools are invoked. |
| Risk classification | Match expected outcomes from the documented policy rules. |
| Approval correctness | Task creation requires an approved proposal version. |
| Reliability | Resume after restart, retry safely and avoid duplicates. |

### Live model request limit

The total testing budget is **10 real DeepSeek API requests**, across all development and verification runs for this project. Retries, manual smoke tests and any LLM-based LangSmith evaluation requests count towards this cumulative limit.

- Automated tests use mocked or scripted model responses by default.
- Configure an opt-in live smoke-test path. Count requests before dispatch, including failed requests and explicit retries, and disable hidden SDK retries or route them through the counter.
- Persist the test budget counter across runs so running the smoke test again cannot reset the allowance. Stop live model dispatch when the total reaches 10.
- Give LangSmith evaluations deterministic checks and fixture model responses by default.
- Limit Qwen test traffic through small batches and embedding caching. Public data tests use recorded fixtures except for focused connectivity checks.

Suggested allocation is up to 2 DeepSeek requests for provider and structured-output verification, up to 6 for a complete live investigation and up to 2 for contingency. The total maximum applies regardless of allocation.

## 12. Implementation stages

| Stage | Outcome | Completion evidence |
| --- | --- | --- |
| 0. Dependency verification | Confirm the supported TypeScript workflow, model, queue and database integrations. | Compatibility record and locked dependency choices. |
| 1. Monorepo foundation | Establish separate backend and ingestion workspaces and local infrastructure. | Both applications start, build and pass health checks. |
| 2. Data and provider integrations | Develop schema, synthetic inventory, DeepSeek and Qwen clients. | Migrations work and provider adapters pass mocked tests. |
| 3. Mastra ingestion | Build source loaders, typed workflow, queue, CLI, API and scheduling. | Manual and scheduled ingestion produce valid indexed records with idempotent retries. |
| 4. Hybrid RAG | Implement hybrid search and evidence retrieval. | Queries return relevant versioned chunks with traceable citations. |
| 5. LangGraph investigation | Implement the evidence collection, asset impact and structured remediation graph. | Fixture investigations produce validated proposals. |
| 6. Human review | Add PostgreSQL graph checkpoints, authorization, review decisions and task creation. | Approve, revise and reject paths work and survive restarts. |
| 7. LangSmith and evaluations | Instrument workflows and run the evaluation dataset. | Correlated traces and deterministic evaluation results. |
| 8. End-to-end verification | Validate the full backend flow, documentation and controlled live smoke tests. | Reproducible Swagger/CLI demonstration within the model request budget. |
| 9. Mastra and AI SDK migration | Replace the ingestion engine and provider adapters while keeping the API and LangGraph review contract. | Workflow compatibility, mocked provider HTTP checks, build, lint and lifecycle regression tests. |

The detailed implementation checklist and stage exit criteria are in [todo.md](../todo.md).

### Stage 9 migration scope

The ingestion worker stays in `ingestion/` and still accepts manual CLI, REST, and scheduled BullMQ jobs. Mastra runs sequential load, parse, metadata, chunk, embed, and persist steps. The workflow preserves content-hash skips, bounded embedding batches, per-document failures, transaction-based version publication, cursor advancement only after success, and progress updates.

The DeepSeek draft adapter uses AI SDK `generateText` with Zod structured output. The shared Bailian adapter uses AI SDK `embed` and `embedMany` through the OpenAI-compatible provider, with 1024-dimensional validation and a ten-text batch limit. LangGraph keeps investigation state and human review. Graph nodes call public intelligence, inventory, and hybrid knowledge services directly. LangSmith manual spans continue to cover investigation, retrieval, providers, and ingestion steps without a LangChain tracer callback.

The selected versions are Mastra 1.91, AI SDK 6.0.351, and OpenAI-compatible provider 2.0.96. AI SDK 6 retains CommonJS exports required by the current Jest setup. The Mastra dependency tree declares Node.js 22.22 or later. The migration does not require a database schema or REST contract change. The fixture suite passed 51 tests, the dedicated REST E2E suite passed 14, and the deterministic evaluation passed 45 checks. No live provider requests were made during migration; the cumulative DeepSeek live test limit remains ten requests.

## 13. MVP completion criteria

- The system runs locally from documented Docker Compose and npm scripts.
- The independent NestJS ingestion application supports manual, API-triggered and scheduled ingestion.
- At least NVD, CISA and an internal Markdown or PDF document can be indexed with Qwen Bailian.
- Asset queries and hybrid RAG retrieval return evidence supporting the investigation.
- LangGraph produces a cited risk assessment and a structured remediation plan using DeepSeek.
- Human approval, revision and rejection work through REST APIs, including after an application restart.
- An approved proposal creates exactly one remediation task and leaves a readable audit trail.
- LangSmith tracing and a reproducible evaluation dataset demonstrate workflow correctness.
- Automated checks pass and cumulative testing uses at most 10 live DeepSeek requests.
