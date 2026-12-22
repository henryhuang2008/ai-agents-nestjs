# Stage 0 compatibility record

This is the historical Stage 0 record. Stage 9 replaced LlamaIndex Workflows with Mastra and direct LangChain provider integrations with Vercel AI SDK 6. See [the current plan](project-plan.md#stage-9-migration-scope) and [checklist](../todo.md#stage-9--mastra-and-vercel-ai-sdk-migration) for the installed stack.

Checked against the npm registry on 20 December 2026. No DeepSeek or Qwen requests were made.

| Component | Published version checked | Finding |
| --- | --- | --- |
| Node.js | 22.20.0 installed | Satisfies the checked framework engine requirements. |
| npm | 10.9.3 installed | Supports npm workspaces. |
| NestJS core and NodeAdapter | 12.7.3 | Both publish the same version. NestJS core requires Node.js 20 or later. |
| NestJS BullMQ integration | 12.0.2 | Peer dependencies include NestJS 12 and BullMQ 6. |
| NestJS Config | 12.1.1 | Peer dependencies include NestJS 12. |
| NestJS Swagger | 12.1.3 | Supports NestJS 12 and Node.js 22.12 or later. |
| LlamaIndex Workflows | 1.1.25 | Published and included as a dependency of the `llamaindex` package. npm marks this package and its core dependencies deprecated and unmaintained. |
| LangGraph.js | 1.8.1 | Supports Node.js 18 or later and LangChain core 1.3.4 or later. |
| LangGraph PostgreSQL checkpointer | 1.2.0 | Supports Node.js 18 or later. |
| LangChain OpenAI integration | 1.9.0 | Supports Node.js 22 or later and LangChain core 1.5.6 or later. |
| LangChain core | 1.5.6 | Supports Node.js 20 or later. |
| BullMQ | 6.9.0 | Compatible with the NestJS BullMQ integration peer range. |
| Prisma | 7.10.1 stable | Supports Node.js 22.12 or later. The npm latest tag pointed to an 8.0 release candidate when checked, so implementation should pin the stable 7 series. |
| TypeScript | 6.0.3 stable | Within the NestJS Swagger peer range. |

The installed LlamaIndex package reexports `createWorkflow` and `workflowEvent` from `@llamaindex/workflow-core`. A typed start event, registered handler and completion event compiled and ran inside a standalone NestJS application context through `npm run verify:workflow --workspace @copilot/ingestion`. The core package is also marked deprecated and refers users to Python LlamaAgents. This project retains the requested TypeScript Workflows package for ingestion and pins its version. [LlamaIndex Workflows npm package](https://www.npmjs.com/package/@llamaindex/workflow)

## Verified integration APIs

| Integration | Evidence and implementation choice |
| --- | --- |
| NestJS ingestion context | `NestFactory.createApplicationContext` resolves the injectable workflow service, executes the typed workflow and closes the context. The local check returned `compatibility-check`. |
| LangGraph.js | `Annotation.Root`, `StateGraph`, two branches from `START`, a reducer for concurrent evidence, `interrupt`, `Command({ resume })` and `MemorySaver` compiled and completed a local graph run. |
| PostgreSQL checkpoints | `PostgresSaver.fromConnString` constructs the checkpointer. The installed type definition requires `await checkpointer.setup()` on first use, then a graph `thread_id`. A database-backed run belongs to Stage 6. |
| DeepSeek through LangChain | `ChatOpenAI` accepts a DeepSeek model, API key, `configuration.baseURL`, and `maxRetries: 0`. `withStructuredOutput` accepts a Zod schema and compiled. Live provider response behavior belongs to the controlled smoke test. |
| Bailian through LangChain | `OpenAIEmbeddings` accepts a configurable model, API key, base URL, dimensions and `maxRetries: 0`. The same model and dimension must be used for document and query embeddings. |
| BullMQ and NestJS | `BullModule.forRoot`, `registerQueue` and `WorkerHost.process` are present in the installed NestJS package. BullMQ 6 exposes `Queue.upsertJobScheduler` for recurring jobs. |
| LangSmith | `traceable` wraps an ingestion step. LangGraph and LangChain use the LangChain tracing integration. Configure `LANGSMITH_TRACING`, `LANGSMITH_API_KEY` and `LANGSMITH_PROJECT` during implementation. |
| Prisma and pgvector | Prisma 7 supports `Unsupported` database fields and parameterized `$queryRaw`. The planned vector column will use `Unsupported("vector(1024)")` with an SQL migration that enables pgvector. Similarity queries will use parameterized raw SQL and cast the query embedding to `vector`. This is a design verified against Prisma's feature and raw query documentation; schema creation and actual database execution belong to later stages. |

The local agent compatibility check is in `backend/src/stage0-compatibility.ts` and ran without any provider or database calls. It is a type and local control flow check, not a claim of live provider or PostgreSQL availability. [LangGraph PostgreSQL checkpointer](https://www.npmjs.com/package/@langchain/langgraph-checkpoint-postgres) [Prisma unsupported database features](https://www.prisma.io/docs/orm/prisma-schema/data-model/unsupported-database-features) [Prisma raw queries](https://www.prisma.io/docs/orm/prisma-client/using-raw-sql/raw-queries)

## Provider configuration

| Setting | Verified value or rule |
| --- | --- |
| DeepSeek API base URL | `https://api.deepseek.com` |
| DeepSeek model for the initial implementation | `deepseek-flash`. The official current API page also lists `deepseek-v4-pro`. Keep the model configurable. |
| DeepSeek key | Obtain from the DeepSeek API console and supply through environment configuration. |
| DeepSeek retries during tests | Set LangChain `maxRetries: 0`. Count real requests before dispatch in the Stage 2 test adapter. |
| Bailian model | `text-embedding-v4`, described by Alibaba Cloud as part of the Qwen3 Embedding family. |
| Bailian vector dimension | Use 1024 for the first schema and index. The model also supports 2048, 1536, 768, 512, 256, 128 and 64 dimensions. Changing the dimension later requires a vector schema and index migration plus re-embedding. |
| Bailian batch and input limits | At most 10 texts per synchronous input list and 8192 tokens per text for `text-embedding-v4`. |
| Bailian endpoint | Use the OpenAI-compatible base URL for the selected region and workspace. The current Beijing documentation shows `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1`. Keep this configurable because it depends on the account region. |
| Bailian key | Supply the Bailian API key through environment configuration. |

These values were checked against the current official provider pages. The DeepSeek model name differs from the earlier placeholder `deepseek-chat`; the compatibility check now uses `deepseek-flash`. No live LLM or embedding requests were sent. [DeepSeek first API call](https://api-docs.deepseek.com/) [Alibaba Cloud synchronous text embedding API](https://help.aliyun.com/zh/model-studio/text-embedding-synchronous-api)

## Dependency security check

The first install reported a high severity Zod advisory. The package was updated from 4.2.0 to 4.6.7, which satisfies LangGraph's peer dependency. The subsequent npm install audit reported zero vulnerabilities. [Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)

Docker CLI 29.0.1 is installed. The Docker Desktop Linux engine was stopped during this check, so container startup remains unverified.

Provider credentials and a running PostgreSQL service are needed for later live integration checks. They are not needed for Stage 0 compatibility checks.
