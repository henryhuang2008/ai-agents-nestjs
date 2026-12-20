# Travel Companion — Implementation checklist

Track the backend MVP described in [plan.md](plan.md). The selected LLM is DeepSeek, with LangChain.js for function calling. The application will integrate Open-Meteo, Nager.Date and Frankfurter, and store user data in PostgreSQL through Prisma.

**Status:** Stages 0–8 complete. The backend MVP and repeatable live demo have passed verification.

## Stage overview

| Stage | Deliverable | Depends on |
|---|---|---|
| 0 | Reviewed scope and technical decisions | Project plan |
| 1 | NestJS foundation and local infrastructure | Stage 0 |
| 2 | Prisma schema, database and migrations | Stage 1, schema approval |
| 3 | Authentication and authorization | Stage 2, guard design approval |
| 4 | Public API integrations | Stage 1 |
| 5 | Trip and expense domain APIs | Stages 2–4 |
| 6 | Conversations and execution history | Stages 2–3 |
| 7 | DeepSeek and LangChain tool orchestration | Stages 4–6 |
| 8 | End-to-end verification and demo | Stage 7 |

Stages 4 and 6 can be developed independently once their prerequisites are ready. Stage 5 follows the exchange-rate integration so that historical expense conversion can be verified through its normal service and REST paths.

## Stage 0 — Scope and design review

- [x] Create the project proposal and document the travel planning and expense use cases.
- [x] Select DeepSeek as the LLM and LangChain.js for function calling.
- [x] Document the technology stack, public APIs, tool registry, proposed schema, REST routes and architecture diagrams.
- [x] Create the local project plan and implementation checklist.
- [x] Confirm the Travel Companion domain and backend-first Swagger MVP.
- [x] Review the proposed public providers, data model, tool signatures and REST contracts.
- [x] Confirm the scope of initial authentication and ownership rules.
- [x] Establish supported Node.js, NestJS, Prisma and LangChain package versions before installing dependencies.
- [x] Confirm access to a DeepSeek API key and a model that supports multi-turn tool calling when preparing the live integration.

**Completed on 2026-12-19.** The [technology stack](plan.md#technology-stack) and [Stage 0 decisions](plan.md#11-stage-0-design-decisions-and-prerequisites) record the version baseline, reviewed design and prerequisite checks. The selected versions are Node.js 22, TypeScript 5.9.3, NestJS 12.7.3, Prisma 7.10.1, `@langchain/deepseek` 1.1.31, `@langchain/core` 1.5.6 and Zod 4.6.7. DeepSeek model `deepseek-flash` passed a live two-request synthetic function-calling check. The local Docker CLI and Compose are installed. The Docker daemon is unavailable and will need to start during Stage 1.

**Exit criteria — met:** The MVP and implementation baseline are documented. Schema and guard changes still follow the approval steps in `AGENTS.md`.

## Stage 1 — NestJS foundation and local infrastructure

### Application scaffold

- [x] Initialize a TypeScript NestJS application in the current repository.
- [x] Create package scripts for build, lint, unit tests, E2E tests and development.
- [x] Configure TypeScript, ESLint, Prettier, Jest and Supertest.
- [x] Establish the feature-module directory structure described in the plan.
- [x] Configure global `ValidationPipe` with whitelist, forbidNonWhitelisted and transform enabled.
- [x] Set up Swagger / OpenAPI with bearer authentication support.
- [x] Verify the scaffold starts and Swagger opens locally.

### Configuration and infrastructure

- [x] Start Docker Desktop if needed and confirm the Linux Docker engine responds.
- [x] Add Docker Compose configuration for PostgreSQL with a persistent data volume.
- [x] Provide an `.env.example` and ignore local environment files containing secrets.
- [x] Configure `@nestjs/config` and validate required environment values through `ConfigService`.
- [x] Define configuration for `DATABASE_URL`, JWT credentials and expiration, `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL`, application port, HTTP timeouts and tool execution limits.
- [x] Confirm the local database connection and document the development startup commands.

**Completed.** The application starts on port 3000 and Swagger returns HTTP 200 with bearer authentication configured. PostgreSQL 17.12 is healthy in Docker Compose, with an authenticated SQL query and loopback connection verified. The project uses NestJS 12.7.3 and Nest CLI 11.0.10 for Node.js 22.20.0 compatibility. Two consecutive builds emitted `dist/main.js`, lint and format checks passed, all seven unit tests passed and both E2E tests passed. See [local-development.md](local-development.md) for startup and verification commands.

**Exit criteria — met:** NestJS starts, configuration validation works, Swagger is available, PostgreSQL starts with Docker Compose and the scaffold checks pass.

## Stage 2 — Prisma schema and database

### Design and approvals

- [x] Present the detailed Prisma schema proposal and migration plan for confirmation before creating or modifying `prisma/schema.prisma`, as required by `AGENTS.md`. See [Stage 2 schema proposal](stage-2-schema.md).
- [x] Settle entity fields for users, trips, expenses, conversations, messages and tool executions.
- [x] Agree UUIDs, foreign keys, relationship deletion behavior, indexes, uniqueness rules and timestamp conventions.
- [x] Settle the user-role representation, the trip status behavior, and the structured message fields required to reconstruct LangChain tool-call history.
- [x] Define unique write operation keys for trip and expense creation, scoped to their owning user or trip.
- [x] Define decimal precision, currency rounding, ISO currency codes, local date handling and effective exchange-rate date storage.

### Implementation

- [x] Install compatible Prisma ORM and Prisma Client dependencies.
- [x] Create the approved PostgreSQL schema and initial migration.
- [x] Implement `PrismaModule` and injectable `PrismaService` with connection lifecycle handling.
- [x] Add the global Prisma exception filter for P2002, P2025 and P2003.
- [x] Generate the Prisma Client using `npx prisma generate`.
- [x] Apply the migration to the local development database and verify the tables, foreign keys and constraints.
- [x] Add safe development seed data or seed instructions for a demo user, trips and sample expenses.

**Completed.** Prisma 7.10.1 dependencies are installed, migration `20261219141616_init` is applied and the client is generated. PostgreSQL contains all six application tables, five foreign keys and 18 check constraints. A transaction verified create/read behavior for all six models, exact decimal storage, correlated tool history, duplicate idempotency rejection and negative-budget rejection. The synthetic data was rolled back. The optional demo seed instructions in [local-development.md](local-development.md) also passed a rollback-only check. The compiled NestJS app starts against the migrated database and Swagger returns HTTP 200. Build, lint, 11 unit tests and two E2E tests pass.

**Exit criteria — met:** The approved schema migrates to PostgreSQL, Prisma Client generates successfully and the application can persist and retrieve records.

## Stage 3 — Authentication and ownership

### Authentication

- [x] Present the JWT and roles guard design for confirmation before implementing authentication guard changes. See [Stage 3 authentication design](stage-3-auth.md).
- [x] Create `auth` and `users` feature modules.
- [x] Implement registration and login DTOs with validation and Swagger property descriptions.
- [x] Implement `POST /auth/register` and `POST /auth/login`.
- [x] Hash passwords with bcrypt inside the service and return safe response DTOs.
- [x] Configure Passport JWT, token signing, token expiration and secret handling via `ConfigService`.
- [x] Implement the approved `JwtAuthGuard`, `RolesGuard`, `@Public()`, `@Roles()` and `@CurrentUser()` behavior required by the repository guidelines.

### Authorization and tests

- [x] Apply explicit guards to the protected `GET /users/me` route.
- [x] Establish the authenticated principal and the owner-scoped user profile lookup.
- [x] Agree the owner-scoped trip, expense and conversation query rules. The approved design tracks implementation of those access paths in Stages 5 and 6.
- [x] Unit-test authentication success, invalid credentials and duplicate registration with mocked Prisma.
- [x] E2E-test public authentication routes, valid tokens, missing/invalid tokens, response DTOs and authorization boundaries.

**Completed.** Registration, JWT login and `GET /users/me` are implemented. The live PostgreSQL smoke test verified bcrypt hashes, normalized registration, duplicate-email `409`, valid and invalid login, safe current-user profiles and missing/invalid token `401`. Temporary accounts were removed after verification. The automated tests also cover expired tokens, missing accounts and current database role restrictions. Build, lint, 18 unit tests and nine E2E tests pass. The approved design leaves the actual trip/expense and conversation ownership access paths to their feature stages.

**Exit criteria — met:** A user can register and authenticate through Swagger, protected requests require a valid token, and sensitive password data stays within the service layer.

## Stage 4 — Public API integrations

### Shared HTTP behavior

- [x] Install and configure `@nestjs/axios` and Axios using injected configuration.
- [x] Define provider response contracts, normalized result types, source metadata and provider-specific error handling.
- [x] Configure bounded timeouts and retries for appropriate transient read failures.
- [x] Restrict outbound provider requests to configured HTTPS base URLs.
- [x] Verify the actual endpoints, supported date/currency ranges, API terms and response shapes against provider documentation and live calls.

### Open-Meteo destination search

- [x] Create a `destinations` module and service for the geocoding API.
- [x] Map results to name, country code, latitude, longitude and timezone.
- [x] Handle empty, duplicate and ambiguous matches without silently choosing a location.
- [x] Test successful geocoding, empty responses and upstream failures.

### Open-Meteo weather forecast

- [x] Create a `weather` module and service.
- [x] Fetch daily maximum/minimum temperature and precipitation probability by coordinates and date range.
- [x] Return local forecast dates, units, provider and retrieval time.
- [x] Handle dates outside the forecast horizon and partial provider data.
- [x] Test successful forecasts, invalid coordinates/date ranges and unavailable forecasts.

### Nager.Date public holidays

- [x] Create a `holidays` module and service.
- [x] Fetch holidays for the requested country/year and filter to the trip dates, including windows spanning two years.
- [x] Return national holidays with normalized names, dates and provider metadata.
- [x] Test unsupported countries, no holidays, year boundaries and provider errors.

### Frankfurter exchange rates

- [x] Create an `exchange-rates` module and service.
- [x] Support latest and historical exchange-rate queries for validated currency pairs.
- [x] Return the reference rate, requested date when applicable, actual effective rate date, currency pair and source.
- [x] Handle same-currency conversion at rate 1 and unsupported or unavailable currency/date combinations.
- [x] Test weekend/holiday effective dates, historical rates, malformed responses and upstream failures.

**Completed.** All four injectable provider services are registered. The live NestJS integration checks confirmed Tokyo geocoding and forecast data, Nager.Date v4 holidays spanning two years, current and historical Frankfurter rates, and controlled errors for unsupported inputs. Stage 4 uses Nager.Date v4 because v3 retires January 31, 2027. Build, lint, 56 unit tests and nine E2E tests pass. See the [public API contracts and live verification](stage-4-public-apis.md).

**Exit criteria — met:** Each provider service has a verified response contract, mocked unit-test coverage, and a successful live-request check for supported inputs. The weather service follows the Open-Meteo non-commercial terms for this portfolio MVP.

## Stage 5 — Trip and expense domain APIs

### Trips

- [x] Create the `trips` feature module with controller, service, DTOs and service tests.
- [x] Agree create/read/list DTO fields and route contracts before making any changes to existing routes.
- [x] Implement `POST /trips`, `GET /trips` and `GET /trips/:id`.
- [x] Validate destination fields, dates, coordinates, budget amount and ISO currency code.
- [x] Persist destination metadata and enforce ownership on list and detail queries.
- [x] Require the authenticated user ID on every trip and expense service access path and scope Prisma queries to that owner, including nested expense lookups.
- [x] Support the proposed optional status filter using the agreed status behavior.
- [x] Apply unique operation keys and return a consistent outcome for retried creations.

### Expenses

- [x] Create the `expenses` feature module with controller, service, DTOs and service tests.
- [x] Implement `POST /trips/:id/expenses` and `GET /trips/:id/expenses`.
- [x] Validate amount, currency, expense date, category and description.
- [x] Read the owned trip and use its budget currency for conversion.
- [x] Obtain the historical exchange rate from the Frankfurter service for a cross-currency expense.
- [x] Convert and round with decimal arithmetic. Save original amount/currency, normalized amount, exchange rate and effective date.
- [x] Persist required records atomically and enforce idempotency with a database constraint.
- [x] Handle duplicate/concurrent requests consistently and reject a reused operation key when its input differs.
- [x] Handle FX failures without saving incomplete expenses or speculative values.

### Budget summary

- [x] Implement `GET /trips/:id/summary`.
- [x] Calculate total spend, remaining budget, daily totals and category totals from stored converted amounts.
- [x] Support zero expenses and negative remaining budget when spending exceeds the budget.
- [x] Use scoped Prisma selections, aggregation and efficient relations to avoid N+1 queries.

### Domain verification

- [x] Complete Swagger documentation for each route, DTO property and relevant response.
- [x] Add unit tests for currency conversion, rounding, totals, missing records, provider failures and idempotency.
- [x] Add endpoint E2E tests covering validation, ownership, happy paths and conflicting writes.

**Completed.** All six trip and expense REST routes are available. A live Frankfurter request converted JPY 12,000 to USD 82.65 using the January 5, 2024 effective rate for the January 6 expense and returned a USD 1,417.35 remaining budget. Retrying created one logical expense, while changing input with the same key returned `409`. The dedicated local PostgreSQL E2E suite verified concurrent idempotency, authenticated ownership, invalid inputs, status/cursor filters, zero and overspent summaries, and safe FX failure handling. Build, lint, 73 unit tests and 14 E2E tests pass. Temporary accounts were cleaned up. See the [Stage 5 REST API guide](stage-5-domain-apis.md).

**Exit criteria — met:** A traveler can manage owned trips, record expenses and retrieve an accurate spending summary through Swagger. A retry creates one logical expense and another user cannot access the trip.

## Stage 6 — Conversations and execution history

- [x] Create `conversations` and supporting message/trace services.
- [x] Require the authenticated user ID on every conversation and message access path and scope Prisma queries to the owning user.
- [x] Implement `POST /conversations` and `GET /conversations/:id/messages`.
- [x] Define the request and response DTOs for `POST /conversations/:id/messages`.
- [x] Persist messages in conversation order with the authenticated ownership context.
- [x] Store the structured metadata needed to reconstruct assistant tool calls and their matching tool responses after a restart.
- [x] Add execution records with call ID, tool name, sanitized arguments/result summary, provider, status and duration.
- [x] Define conversation message request idempotency and safe handling of simultaneous requests to the same conversation.
- [x] Keep logs and responses free of credentials, password hashes and sensitive provider metadata.
- [x] Test conversation creation, history retrieval, order, idempotency and cross-user isolation.

**Completed.** Conversation creation and paginated history are available through JWT-protected REST endpoints. Transactional turn claims and message sequencing serialize concurrent requests; completed retries replay the existing turn, and failed or expired latest turns support fenced recovery. Assistant tool calls, correlated TOOL results, sanitized trace data, provider, execution status and duration persist in PostgreSQL. Public history exposes safe message and execution summaries. The dedicated local E2E suite verified ownership, concurrency, idempotency, ordered history, tool result completion and lease recovery. A separate compiled-app restart check reconstructed four ordered messages and a matched tool result and replayed the original completed turn. Build, lint, 85 unit tests and 20 E2E tests pass, and all temporary accounts were removed. See the [Stage 6 conversation guide](stage-6-conversations.md) for the message submission contract and storage APIs prepared for Stage 7.

**Exit criteria — met:** Authenticated conversation and execution data persist in PostgreSQL and can support the multi-turn assistant. The message endpoint contract is documented for Stage 7.

## Stage 7 — DeepSeek and LangChain tool orchestration

### Model integration

- [x] Install compatible `@langchain/deepseek`, `@langchain/core` and `zod` packages.
- [x] Create the `assistant` feature with an injectable orchestration service and model adapter.
- [x] Initialize `ChatDeepSeek` using `ConfigService` and a configured tool-capable model.
- [x] Verify a real model can return structured tool calls and accept matching `ToolMessage` results.
- [x] Define the system instructions for accurate source-backed answers, clarification of ambiguity and authorized actions.

### Typed tool registry

Implement and validate all ten tools using Zod argument schemas, consistent result contracts and the existing NestJS services.

- [x] `search_destinations` — Open-Meteo geocoding.
- [x] `get_weather_forecast` — Open-Meteo forecast.
- [x] `get_public_holidays` — Nager.Date.
- [x] `get_exchange_rate` — Frankfurter.
- [x] `list_trips` — user-scoped trip query.
- [x] `get_trip` — owned trip lookup.
- [x] `create_trip` — validated and idempotent trip creation.
- [x] `record_expense` — owned trip, historical FX conversion and safe expense write.
- [x] `get_trip_expenses` — owned trip expense query.
- [x] `get_trip_summary` — deterministic budget summary.

### Tool-calling loop

- [x] Bind registered tools using `ChatDeepSeek.bindTools()`.
- [x] Load the authenticated conversation and construct LangChain messages.
- [x] Invoke the model and inspect the returned `AIMessage.tool_calls`.
- [x] Resolve registered calls by name and validate arguments and access before invocation.
- [x] Run independent reads concurrently where safe. Resolve dependent calls sequentially.
- [x] Execute each authorized write only with essential inputs and explicit user intent. Use server-controlled operation keys.
- [x] Return normalized results using `ToolMessage` with the corresponding `tool_call_id`.
- [x] Append the original AI message and matching tool messages before invoking DeepSeek again.
- [x] Persist messages and sanitized execution traces. Reconstruct the required provider-compatible message sequence for later turns.
- [x] Enforce the configured limit on model/tool iterations and handle malformed tool calls, provider errors and partial results.
- [x] Complete `POST /conversations/:id/messages` to return the final answer, message IDs, source metadata and summarized tool trace.

### Tool verification

- [x] Unit-test the orchestrator with a mocked chat model and mocked tools.
- [x] Cover zero, one and multiple tool calls, incorrect tool names, invalid arguments, matching call IDs and iteration limits.
- [x] Verify independent reads, dependent calls, private data ownership and safe write retries.
- [x] Verify unknown or unauthorized calls produce a safe error and do not reach a provider or database write.
- [x] E2E-test the authenticated message endpoint with deterministic model and provider test doubles.

**Completed.** All ten typed tools are connected to the authenticated DeepSeek/LangChain message endpoint. Build, lint, 95 unit tests and 23 E2E tests passed. Actual DeepSeek invoked Open-Meteo and Frankfurter, returned a source-backed answer, and saved an owned trip in a follow-up turn using the conversation context. A completed retry returned the same stored response and the temporary test data was removed. See the [Stage 7 assistant guide](stage-7-assistant.md).

**Exit criteria — met:** A chat request invokes registered tools through LangChain, uses their results in a final DeepSeek response and records a usable execution trace. The same domain services serve both REST and AI tools.

## Stage 8 — End-to-end verification and demo

### User journeys

- [x] Register and log in through Swagger.
- [x] Ask DeepSeek about Tokyo, including forecast, public holidays and a USD-to-JPY conversion. Verify actual public-provider calls and source dates.
- [x] Ask the assistant to save an explicitly specified trip, then verify it through the trip REST endpoint.
- [x] Ask the assistant to record a JPY expense for a USD-budget trip. Verify historical FX lookup, the stored conversion and remaining budget.
- [x] Ask a question that combines a saved trip with a live forecast and exchange rate.
- [x] Restart the application and confirm trips, expenses and conversation history remain available.

### Failure and boundary scenarios

- [x] Verify invalid dates, ambiguous locations, unsupported currencies and weather dates outside the forecast horizon.
- [x] Verify provider timeout/rate-limit handling and that available results can still be reported when an optional provider fails.
- [x] Verify FX unavailability leaves no incomplete expense.
- [x] Verify concurrent duplicate writes create one logical record.
- [x] Verify invalid tokens and cross-user trip/conversation access are rejected.
- [x] Verify tool loop limits, mismatched model call IDs and malformed tool arguments result in controlled errors.
- [x] Confirm secrets and sensitive Prisma fields are absent from response DTOs, logs and tool traces.

### Documentation and delivery

- [x] Document local prerequisites, installation, PostgreSQL startup, environment configuration, migrations and application startup.
- [x] Document Swagger access, sample requests and the repeatable live DeepSeek/public API demo.
- [x] Record the selected provider/model version and any actual limitations found during integration.
- [x] Run and record all applicable project verification commands in the required order.

**Completed.** The interactive Swagger registration, login and profile flow succeeded. The live DeepSeek demo passed twice with Open-Meteo, Nager.Date, Frankfurter and PostgreSQL. It verified USD 74.30 converted from JPY 12,000, USD 1,425.70 remaining, combined private and public data, restart recovery and idempotent replay. Boundary checks, build, lint, 98 unit tests and 25 E2E tests passed. All temporary demo accounts and data were removed. See the [Stage 8 demo guide](stage-8-demo.md) and [repeatable live script](../scripts/live-demo.cjs).

**Exit criteria — met:** The three public integrations, PostgreSQL persistence and DeepSeek tool calling work together in an authenticated, repeatable real-world demo. All required checks pass.

## Verification workflow

Use the repository instructions in [AGENTS.md](../AGENTS.md) at the end of each implementation task. Run applicable checks in the following order.

1. `npx prisma generate` when the Prisma schema changed.
2. `npm run build`
3. `npm run lint`
4. `npm run test`
5. `npm run test:e2e` when endpoints or DTOs changed.

Unit tests use NestJS testing utilities and mock Prisma and external dependencies. E2E tests exercise the application with isolated test data. Live public API and DeepSeek smoke checks supplement automated tests during the integration milestone.

## MVP completion checklist

- [x] Each registered AI tool is implemented and validated.
- [x] One natural-language request triggers live external API calls.
- [x] One natural-language request combines live API information with a user-specific PostgreSQL query.
- [x] One explicit expense-recording request safely writes a complete converted expense and returns the updated budget.
- [x] Repeated requests and restarts preserve accurate persisted state.
- [x] Authentication, ownership, input validation, Swagger documentation and failure handling meet the repository guidelines.
- [x] All applicable build, lint, unit test and E2E checks pass.
- [x] Local setup and the complete demo are reproducible.



