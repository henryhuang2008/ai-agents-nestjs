# Travel Companion — AI tool-calling project plan

**Stages 0–6 complete · Backend, domain operations and conversation persistence verified**

Build a conversational travel planner and expense assistant that helps people plan trips, check destination conditions, save trip details, and track spending across currencies. The system will use DeepSeek and LangChain.js to select and execute typed backend tools that access live public APIs and a persistent PostgreSQL database. The same assistant can answer questions before, during, and after a trip.

## 1. Product overview

**Working name — Travel Companion**

Target users are independent travelers planning international trips and managing their budgets. Their practical problem is that forecasts, holidays, exchange rates, itineraries, and expense records live in separate systems. The assistant brings these together in a single conversation.

- **Before travel:** Find a destination, review national public holidays, look at available weather forecasts, convert a budget and save a trip.
- **During travel:** Record expenses in local currency, review the remaining budget, and check the weather on a particular date.
- **After travel:** Retrieve the trip and its spending breakdown, including the historical FX rates used at the time of each expense.

> [!NOTE]
>
> **Why this project is a good tool-calling exercise**
>
> The assistant needs live external information and private, user-specific records. A request to record a Japanese-yen expense in a US-dollar trip requires a PostgreSQL read, a public exchange-rate API call, deterministic conversion, and a PostgreSQL write. This provides a realistic reason for the model to coordinate several tools in one conversation.

## 2. Minimum viable product

1. Register and sign in, then chat with the authenticated assistant.
2. Find destinations and get date-specific weather forecasts, national public holidays, and foreign exchange rates.
3. Create trips with dates, destination details, a budget and budget currency. List and retrieve the user's saved trips.
4. Record and list expenses with original and converted amounts. Calculate day-by-day and category spending, total spend and remaining budget.
5. Keep conversation history and a tool execution record, including provider, status and duration. Return source details for live information.

Proposed delivery is a NestJS REST API with Swagger and a Docker Compose PostgreSQL instance for local development. A web chat interface, trip editing/deletion, bookings and automated notifications can be considered after the core workflow is working.

## 3. Public API integrations

The supplied GitHub repository is a curated API directory. The following three providers are listed with HTTPS and no API key requirement. The backend integrates their documented endpoints directly. Provider availability, supported currencies and terms were confirmed in Stage 4. [Public APIs catalog](https://github.com/public-apis/public-apis)

### Open-Meteo — destination search and weather

- `GET https://geocoding-api.open-meteo.com/v1/search?name=Tokyo` — resolve a city to candidate locations, coordinates, country code and timezone.
- `GET https://api.open-meteo.com/v1/forecast` — fetch daily minimum/maximum temperature and precipitation probability for coordinates and dates.
- Free API access is intended for non-commercial use. The proposed MVP is a learning/portfolio deployment under those terms. Dates beyond the available forecast horizon return a clear availability message. [Open-Meteo documentation](https://open-meteo.com/en/docs) · [Geocoding documentation](https://open-meteo.com/en/docs/geocoding-api)

### Nager.Date — public holidays

- `GET https://nagerholidays.com/api/v4/Holidays/{countryCode}/{year}` — fetch public holidays for a country and year. Stage 4 uses v4 because the provider retires v3 on January 31, 2027.
- Filter the dates to the trip window, using local calendar dates. MVP displays national public holidays. The response includes its holiday source to support accurate travel planning. [Nager.Date v4 documentation](https://github.com/nager/Nager.Date/blob/main/doc/examples/rest-api.md)

### Frankfurter — currency exchange rates

- `GET https://api.frankfurter.dev/v1/latest?base=USD&symbols=JPY` — retrieve the latest available reference rate.
- `GET https://api.frankfurter.dev/v1/{date}?base=JPY&symbols=USD` — retrieve a historical rate to convert an expense.
- Store the actual effective rate date returned by the provider, including when the applicable business-day rate precedes the requested date. Rates are reference values and may differ from card transaction rates. [Frankfurter](https://frankfurter.dev/)

## 4. Tool-calling architecture

```mermaid
flowchart TD
    U[User / Swagger client] --> C[NestJS assistant controller]
    C --> A[Assistant orchestration / LangChain.js]
    A <--> L[DeepSeek chat model]
    A --> T[LangChain tools and NestJS executor]
    T --> W[Geocoding and weather service]
    T --> H[Holiday service]
    T --> F[Exchange rate service]
    T --> D[Trips and expenses services]
    W --> OM[Open-Meteo API]
    H --> ND[Nager.Date API]
    F --> FF[Frankfurter API]
    D --> P[(PostgreSQL via Prisma)]
    A --> P
    T --> A
```

1. The client sends a message to the authenticated assistant endpoint. NestJS loads the conversation, registers LangChain tools and binds their schemas to `ChatDeepSeek` with `.bindTools()`.
2. LangChain represents DeepSeek's response as an `AIMessage` containing either a final answer or structured `tool_calls` with names, JSON arguments and call IDs.
3. The NestJS assistant executor resolves each call against the registered LangChain tools, validates its Zod schema and required authorization, and invokes the corresponding service. Independent reads may run concurrently. Dependent calls run in order.
4. The assistant records applicable results, converts them into LangChain `ToolMessage` objects with the matching `tool_call_id`, appends them after the original `AIMessage` and invokes the model again. DeepSeek can request further tools using those results.
5. The bounded tool-calling loop ends with a final response or an execution limit. The client receives the reply, relevant sources and a trace of the tools used.

## 5. Proposed tool registry

| Tool | Arguments | Result / source |
|---|---|---|
| `search_destinations` | `query` | Matching coordinates and country codes / Open-Meteo |
| `get_weather_forecast` | coordinates, start and end dates | Daily forecast / Open-Meteo |
| `get_public_holidays` | country code, start and end dates | Holiday dates / Nager.Date |
| `get_exchange_rate` | base, quote, optional date | Rate and effective date / Frankfurter |
| `list_trips` | optional status | User's trips / PostgreSQL |
| `get_trip` | trip ID | Trip, budget and dates / PostgreSQL |
| `create_trip` | name, resolved destination, dates, budget, currency | Saved trip / PostgreSQL |
| `record_expense` | trip ID, amount, currency, date, category, description | Saved expense and normalized amount / PostgreSQL + FX service |
| `get_trip_expenses` | trip ID, optional date range and category | Filtered expenses / PostgreSQL |
| `get_trip_summary` | trip ID | Total and remaining budget, spending breakdown / PostgreSQL |

Tools carry Zod schemas, descriptions and explicit result contracts. LangChain supplies the function-calling protocol and schema conversion. NestJS validates arguments and handles execution, persistence and access control. User identity comes from the authenticated request context. Database calculations and money rounding live in NestJS services, with Prisma queries scoped to the authenticated user. Unrecognized tools and invalid arguments return structured errors.

### Example LangChain tool definition

```typescript
import { ChatDeepSeek } from '@langchain/deepseek';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';

// Inside the NestJS assistant service, with injected services.
const getExchangeRate = tool(
  async ({ base, quote, date }) => {
    const result = await exchangeRatesService.getRate({
      base,
      quote,
      date: date ?? undefined,
    });
    return JSON.stringify(result);
  },
  {
    name: 'get_exchange_rate',
    description: 'Get a latest or historical reference rate.',
    schema: z.object({
      base: z.string().regex(/^[A-Z]{3}$/),
      quote: z.string().regex(/^[A-Z]{3}$/),
      date: z.iso.date().nullable().describe('Null for latest'),
    }).strict(),
  },
);

const llm = new ChatDeepSeek({
  apiKey: configService.getOrThrow<string>('DEEPSEEK_API_KEY'),
  model: configService.getOrThrow<string>('DEEPSEEK_MODEL'),
});

const llmWithTools = llm.bindTools([getExchangeRate]);
```

## 6. Example user journeys

### A. Plan a trip using live data

**User:** “I’m going to Tokyo next week with a USD 1,500 budget. How much is that in yen, and should I bring an umbrella?”

The assistant resolves Tokyo through `search_destinations`, then calls `get_weather_forecast`, `get_public_holidays` (for the trip dates, if relevant), and `get_exchange_rate` using the resolved location and requested currencies. It replies with the forecast, available holiday information, converted budget and source dates. It asks for clarification if the dates or location are ambiguous and offers to create the trip.

### B. Save a trip and record a real expense

**User:** “Save this as Tokyo 2027. Also record ¥12,000 for dinner yesterday.”

After resolving any missing trip dates or expense date, `create_trip` inserts the trip and returns its ID. `record_expense` reads the trip budget currency, fetches the historical JPY→USD rate, converts using decimal arithmetic and saves the expense with its source rate and date. A subsequent `get_trip_summary` returns the updated balance. A repeated write request with the same operation ID returns the existing expense.

Illustrative amounts only. If the rate returned were 0.0065 USD per JPY, ¥12,000 would equal $78.00 and the $1,500 budget would have $1,422.00 remaining, assuming no other expenses.

### C. Combine a stored trip and a public API

**User:** “What is my remaining budget in yen, and will the weather be good for walking tomorrow?”

The assistant identifies the user's trip, obtains its budget summary from PostgreSQL, and calls Frankfurter and Open-Meteo using the stored currency and coordinates. This uses the persisted trip context and two live data sources in one answer. An ambiguous trip selection is resolved with the user.

## 7. PostgreSQL data model

| Entity | Main fields and purpose |
|---|---|
| `User` | UUID, unique normalized email, passwordHash, role, timestamps. Owns trips and conversations. |
| `Trip` | UUID, userId, name, city, countryCode, latitude, longitude, timezone, startDate, endDate, budgetAmount, budgetCurrency, idempotencyKey and requestHash. |
| `Expense` | UUID, tripId, category, description, amount, currency, expenseDate, convertedAmount, convertedCurrency, fxRate, fxRateDate, idempotencyKey and requestHash. |
| `Conversation` | UUID, userId, nextSequence, timestamps. Groups assistant messages. |
| `Message` | UUID, conversationId, sequence, role, content, structured tool-call metadata, turn operation key and timestamps as applicable. Stores user, assistant and tool messages in order. |
| `ToolExecution` | UUID, messageId, toolCallId, toolName, provider when applicable, validated arguments, sanitized result summary, status, durationMs, createdAt. Supports debugging and trace history. |

```mermaid
erDiagram
    USER ||--o{ TRIP : owns
    TRIP ||--o{ EXPENSE : contains
    USER ||--o{ CONVERSATION : starts
    CONVERSATION ||--o{ MESSAGE : contains
    MESSAGE ||--o{ TOOL_EXECUTION : triggers
```

Use PostgreSQL `numeric` through Prisma `Decimal` for money and rates, date-only fields for trip and expense dates, UUIDs for IDs, unique email and scoped idempotency keys, and indexes on foreign keys and common date filters. Store the booked conversion on every expense for reproducible historical totals. Use a transaction when an expense write and its associated integrity-critical records must commit together. Return safe response DTOs.

Trip status is derived from the destination's local calendar date as `UPCOMING`, `ACTIVE` or `COMPLETED`. Monetary API fields use decimal strings and currency-aware rounding. Message history preserves original tool-call IDs and corresponding tool results for later turns. The implemented [Stage 2 schema design](stage-2-schema.md) defines the approved types, constraints, idempotency keys and relationships.

## 8. Backend implementation plan

### Technology stack

| Layer | Technology and purpose |
|---|---|
| Runtime and language | Node.js 22 LTS (22.20.0 locally), npm 10.9.3, TypeScript 5.9.3 |
| Backend framework | NestJS 12.7.3 (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-node`, `@nestjs/testing`), Nest CLI 11.0.10 — feature modules, dependency injection and the native Node HTTP adapter. |
| LLM | DeepSeek `deepseek-flash` — natural-language reasoning and function selection |
| AI tool calling | LangChain.js (`@langchain/deepseek` 1.1.31, `@langchain/core` 1.5.6) — tool definitions, `bindTools()` and message handling |
| Tool validation | Zod 4.6.7 — typed function arguments and schema validation |
| REST validation | `class-validator`, `class-transformer` — request DTO validation and transformation |
| Database | PostgreSQL 17 (`postgres:17` for local Docker Compose) — persistent user, trip, expense and conversation data |
| ORM | Prisma 7.10.1 (`prisma`, `@prisma/client`, `@prisma/adapter-pg`) with the PostgreSQL `pg` driver — schema, migrations and typed queries |
| HTTP integrations | `@nestjs/axios` 12.0.2 and Axios 1.22.0 — external API requests, timeouts and response handling |
| Public APIs | Open-Meteo for destination search and weather, Nager.Date for public holidays, Frankfurter for exchange rates |
| Authentication | `@nestjs/jwt` 12.0.5, `@nestjs/passport` 12.0.2, `passport` 0.7.0, `passport-jwt` 4.0.1 and bcrypt 6.0.0 — sign-in, protected routes and password hashing |
| API docs and testing client | Swagger / OpenAPI (`@nestjs/swagger` 12.1.3) — interactive backend demo |
| Configuration | `@nestjs/config` 12.1.1 — validated environment variables, database URL and DeepSeek credentials |
| Testing | Jest, `@nestjs/testing` and Supertest — unit, integration and endpoint E2E coverage |
| Linting and formatting | ESLint and Prettier |
| Local infrastructure | Docker Compose — local PostgreSQL instance |

### Authentication and authorization guards

NestJS guards should enforce security before an endpoint or AI tool executes application logic. This project uses a JWT authentication guard plus role and ownership authorization.

- **JWT guard:** Verifies the access token and loads the authenticated user into `request.user`. It answers “Who is the caller?”
- **Role guard:** Checks whether the authenticated role is allowed to invoke the route or operation. It answers “What category of user is allowed?”
- **Ownership guard or owner-scoped service query:** Checks that a trip, conversation or expense belongs to the authenticated user. It answers “May this caller access this specific resource?”
- **Public decorator:** Marks registration and login endpoints as public when the JWT guard is used globally.
- **Current-user decorator:** Reads the authenticated user from `request.user` and supplies it to controller methods.

Guards should run in a clear sequence:

```text
Authentication -> role authorization -> tenant or ownership authorization -> business operation
```

For most REST applications, JWT plus role and ownership/tenant checks is a common and practical baseline. The other guard types may also be selected where their application model requires them:

| Guard type | Best fit |
|---|---|
| Session guard | Traditional server-rendered websites or same-origin web apps |
| JWT/OIDC guard | Mobile apps, SPAs and REST APIs |
| API-key guard | Public developer APIs and server-to-server integrations |
| Role guard | Admin, enterprise and permission-based routes |
| Ownership guard | Trip, conversation, expense or document access |
| Tenant guard | SaaS applications with organization or customer isolation |
| Subscription/feature guard | Paid or feature-gated functionality |
| MFA or step-up-auth guard | Sensitive payment, account or administrative operations |
| OAuth scope guard | Machine-to-machine APIs and delegated third-party access |

For this MVP, registration and login are public. Business routes use JWT authentication and owner-scoped service queries. The assistant must not treat model reasoning as an authorization boundary: every tool call must validate Zod arguments and the authenticated user's ability to read or write the affected resource. AI-agent-specific guards may additionally enforce tool allowlists, tenant isolation, approval requirements, usage limits and protection against irreversible actions.

Do not rely on prompts alone for security. A guard provides a mechanical code boundary, while prompts guide model behavior. Authentication alone does not prove that a caller may access a particular resource, so role, tenant or ownership authorization remains necessary.

**LLM configuration.** Use the official `ChatDeepSeek` integration and `.bindTools()` with typed functions and a NestJS-controlled execution loop. Read `DEEPSEEK_API_KEY` and `DEEPSEEK_MODEL` through `ConfigService`. Set the initial model to `deepseek-flash`. A live synthetic call confirmed the model selects a function, accepts a matching tool-call result and produces a final answer. Stage 7 verified the same protocol through the installed LangChain adapter. [LangChain DeepSeek integration](https://docs.langchain.com/oss/javascript/integrations/chat/deepseek) · [DeepSeek function calling guide](https://api-docs.deepseek.com/guides/function_calling)

**Version compatibility.** The installed Node.js version (22.20.0) satisfies the selected NestJS, Prisma, Swagger and LangChain Node.js engine requirements. TypeScript 5.9.3 meets the declared Prisma and Swagger peer requirements. LangChain DeepSeek 1.1.31 accepts LangChain Core 1.x, and Core 1.5.6 uses Zod 4.6.6 or newer within major 4. Use stable Prisma 7.10.1 for the CLI, client and PostgreSQL adapter. The NestJS framework packages are pinned to the latest stable release at the time of the adapter migration (12.7.3), and the application explicitly initializes `NodeAdapter` from `@nestjs/platform-node`. Other NestJS integrations use compatible independently versioned packages. For Prisma 7, verify the generated client's module format and driver-adapter integration against the NestJS build in Stage 2.

**HTTP adapter verification.** A clean dependency installation, build, lint, all 98 unit tests and all 25 HTTP E2E tests passed with NestJS 12.7.3 and `NodeAdapter`. The E2E suite verifies the adapter instance, Swagger UI, its CSS and JavaScript assets, OpenAPI generation, JWT authorization and the PostgreSQL-backed features.

**Browser CORS.** Set `CORS_ORIGINS` in `.env` to a comma-separated list of exact frontend origins, for example `http://localhost:5173,https://travel.example.com`. Include the scheme and any non-default port. Use the origin without a path or trailing slash. An empty or unset list leaves CORS disabled. Same-origin requests, including Swagger served by NestJS, work with the default configuration.

The shared app setup enables CORS through `NodeAdapter` for `GET`, `HEAD`, `POST` and `OPTIONS` and allows the `Authorization`, `Content-Type` and `Idempotency-Key` request headers. Browser clients authenticate with bearer tokens and cross-origin cookie credentials are disabled. NestJS checks authentication and resource ownership on the actual API request after preflight.

### Source modules

```text
src/
  assistant/         # Chat endpoint and tool execution loop
    model/           # DeepSeek adapter and system instructions
    messages/        # LangChain history reconstruction and correlation
    tools/           # Tool registry, Zod schemas and write authorization
  auth/              # JWT authentication, guards and decorators
  users/             # Accounts and current-user profile
  conversations/     # Conversation endpoints and storage
    dto/
    history/         # Message mapping and redaction
    turns/           # Turn claims, execution persistence and recovery
  trips/             # Owned trips and budget summaries
  expenses/          # Expenses and historical FX conversion
  destinations/      # Open-Meteo geocoding
  weather/           # Open-Meteo forecast
  holidays/          # Nager.Date
  exchange-rates/    # Frankfurter reference rates
  public-api/        # Shared provider HTTP client and contracts
  common/            # Shared idempotency and pagination utilities
    domain/          # Currency, money, calendar and validation helpers
    dto/
  config/            # Environment configuration
  prisma/            # Database access module and service
    filters/         # Prisma HTTP exception mapping
  prisma/generated/prisma/  # Generated Prisma client
  app.module.ts
  app.setup.ts
  main.ts
```

Each REST feature follows the repository's controller, service, module, DTO and test conventions. Unit tests sit beside the production files they verify. Provider services expose typed methods and normalize external responses. The assistant reuses those same domain services via dependency injection.

### Proposed REST routes

| Method and route | Main input | Successful response |
|---|---|---|
| `POST /auth/register` | Email, password | `201` safe user response |
| `POST /auth/login` | Email, password | `200` JWT access token |
| `GET /users/me` | Bearer token | `200` authenticated user's safe profile |
| `POST /conversations` | Authenticated user | `201` conversation ID and timestamps |
| `POST /conversations/:id/messages` | Message content, `Idempotency-Key` | `201` final assistant reply, messages, sources and trace summary |
| `GET /conversations/:id/messages` | Optional cursor and limit | `200` ordered, owned conversation history |
| `GET /trips` | Optional status, cursor and limit | `200` owned trip list |
| `POST /trips` | Trip details, `Idempotency-Key` | `201` persisted trip |
| `GET /trips/:id` | Trip ID | `200` owned trip details |
| `POST /trips/:id/expenses` | Expense details, `Idempotency-Key` | `201` persisted expense and converted amount |
| `GET /trips/:id/expenses` | Optional date range, category, cursor and limit | `200` owned expense list |
| `GET /trips/:id/summary` | Trip ID | `200` spend, remaining budget and breakdowns |

Swagger documents request and response DTOs, status codes and bearer authentication. The conversation route returns the final assistant message, IDs, source metadata and a summarized tool trace. Authentication and ownership checks apply to each trip, conversation and expense access path.

Registration and login are public. All business routes use JWT authentication and owner-scoped service queries. Registered accounts default to `USER`, and `ADMIN` is reserved for future administrative routes. No administrative routes are included in the MVP. Missing or inaccessible resources return `404`, invalid inputs return `400`, authentication failures return `401`, a role restriction returns `403`, and conflicting unique inputs or idempotency keys return `409`.

The client supplies an `Idempotency-Key` header for trip creation, expense creation and chat message submission. The backend scopes that key to the user and action or resource, associates retries with the same operation, and derives stable write IDs for individual assistant actions within a turn. An identical retry returns the recorded result. Reusing a key with different normalized input produces a conflict. A model-generated tool-call ID is used for protocol correlation, while persisted operation identity controls write deduplication.

## 9. Reliability and behavior

- **Write safety.** Require an explicit save or record request in the conversation and all essential fields before executing a write. Use a server-generated durable operation ID and unique database constraint to prevent duplicate expenses or trips on retry.
- **External API failures.** Use timeouts, bounded retries for appropriate read errors, provider-specific adapters and source timestamps. If required FX data is unavailable, report the problem and preserve the write for a safe retry. When optional information is unavailable, return the rest of the answer.
- **Tool execution.** Only registered LangChain tools can run. Validate every argument, restrict providers to known HTTPS hosts, enforce a configurable maximum number of tool iterations and correlate DeepSeek tool call IDs with `ToolMessage` results.
- **Access and observability.** Enforce JWT and ownership within services, keep secrets in configuration, redact sensitive values from logs and traces, and use structured errors. Record tool duration and result status.

## 10. Implementation milestones and acceptance

1. **Foundation.** Scaffold NestJS, PostgreSQL, Prisma, environment validation, authentication and Swagger. Agree the schema and route contracts before implementation.
2. **Public APIs.** Implement geocoding, weather, holiday and currency services. Verify real endpoint responses, normalization, failure handling and supported currency/date ranges.
3. **Domain functionality.** Implement trips and expenses with historical exchange-rate conversion, deterministic budget calculations and database persistence. Add unit and E2E coverage for normal paths and ownership boundaries.
4. **Tool calling.** Register Zod-typed LangChain functions, integrate DeepSeek, implement the bounded `.bindTools()` execution loop and persist messages and traces. Exercise independent reads, dependent calls and safe writes.
5. **Integration and demo.** Prepare seed data and a repeatable Swagger demo, with setup instructions and automated verification.

**Definition of done**

- A natural language prompt triggers a real external API request and includes a source-backed answer.
- A saved trip and expenses survive application restarts and are retrievable through chat.
- A single prompt can combine a PostgreSQL read with multiple provider calls, and an expense prompt performs an authorized write exactly once.
- Currency math is reproducible from stored values. Invalid dates, provider timeouts, duplicate writes, and cross-user access are covered by verification scenarios.
- Project checks pass in repository order — Prisma generation when the schema changes, build, lint, unit tests and endpoint E2E tests.

## 11. Stage 0 design decisions and prerequisites

### Design baseline

- Proceed with **Travel Companion**, a backend-first MVP demonstrated through Swagger. A frontend may be added in a later milestone.
- Retain Open-Meteo destination search and forecasts, Nager.Date national holidays and Frankfurter reference exchange rates. These providers are listed in the public API catalog with HTTPS and no API key requirement. Stage 4 will verify current endpoint contracts and live responses.
- Use the six proposed PostgreSQL entities, the ten tool definitions and the REST contracts documented above as the implementation baseline. Resolve exact schema fields, constraints and migrations in Stage 2 before schema approval.
- Implement JWT authentication, a default `USER` role and owner-scoped access. Stage 3 will present the authentication guard design for confirmation before guard changes.
- Use a stable, PostgreSQL-backed write operation identity for retries, decimal arithmetic for expense conversion and a bounded NestJS-controlled LangChain tool loop.

### Prerequisite checks — 2026-12-19

| Check | Result |
|---|---|
| Node.js and npm | Node.js 22.20.0 and npm 10.9.3 detected. |
| Docker and Compose | Docker 29.0.1 and Compose 2.40.3-desktop.1 installed. The Linux Docker daemon was unavailable. Start Docker Desktop and validate the engine in Stage 1. |
| PostgreSQL | PostgreSQL 17 selected for local Compose. No application database has been created. |
| Package version metadata | Selected stable NestJS, Prisma, LangChain, TypeScript and Zod versions checked against the public npm registry and upstream LangChain manifest. Dependency installation and build verification remain Stage 1–2 work. |
| DeepSeek credential | A configured key authenticated successfully against the DeepSeek model-list endpoint. The key is managed outside the project documents. |
| DeepSeek model | Account exposes `deepseek-flash` and `deepseek-v4-pro`; select `deepseek-flash`. The model returned `get_probe_value`, accepted the correlated synthetic tool response `stage0-ok` and stopped with a final answer. |
| Application checks | The project is still documentation-only and has no `package.json` or Prisma schema. Build, lint and tests become runnable after scaffolding. |

The Stage 0 review is complete. Stage 1 established the NestJS foundation, local development infrastructure and environment. Schema and authentication guard work will retain their separate approval steps under [AGENTS.md](../AGENTS.md).

## 12. Stage 1 implementation status

- NestJS 12.7.3 starts with validated configuration, global request validation and Swagger at `/docs`. The OpenAPI document includes the planned bearer authentication scheme.
- Docker Compose runs PostgreSQL 17.12 on loopback port 5432 with a persistent volume. An authenticated SQL query succeeded.
- Dependencies are locked. Nest CLI 11.0.10 was selected during installation to match the local Node.js patch version. Jest uses ESM mode for NestJS 12 compatibility.
- Build (including a repeated clean build), lint, seven unit tests and two E2E tests pass.
- Stage 2 implemented the Prisma schema and migration after approval.

## 13. Stage 2 implementation status

- The six-model Prisma 7.10.1 schema is implemented, and migration `20261219141616_init` is applied to PostgreSQL 17.12.
- Five foreign keys and 18 check constraints were verified. Rolled-back integration tests verified all models, decimal expense values, message/tool history and operation-key constraints.
- The global Prisma service and exception filter are active. Build, lint, 11 unit tests, two E2E tests and the real Swagger startup check passed.
- The [Stage 2 schema design](stage-2-schema.md) records approved fields and relationships. Optional demo seed instructions are available in the [local development guide](local-development.md).
- Stage 3 implemented the JWT and roles guard design after confirmation.

## 14. Stage 3 implementation status

- Registration, login and the protected profile endpoint are active. JWTs use HS256, configurable expiry, issuer and audience. The strategy reads the current account and role from PostgreSQL. Passwords use bcrypt with 12 rounds.
- `JwtAuthGuard`, `RolesGuard`, `@Public()`, `@Roles()` and `@CurrentUser()` provide the approved authorization foundation. Trip, expense and conversation ownership checks will be implemented with their services in Stages 5 and 6.
- Live PostgreSQL authentication and user isolation checks passed. Build, lint, 18 unit tests and nine E2E tests pass.
- The [Stage 3 authentication design](stage-3-auth.md) and [local development guide](local-development.md) document the approved implementation and Swagger walkthrough. Stage 4 implemented public API integrations.

### Dependency factories and database connections

Use NestJS `useFactory` (including `registerAsync`) when a provider or module needs values that are only available through dependency injection or asynchronous initialization. The JWT module uses `useFactory` because its signing configuration is built from `ConfigService`, including `JWT_SECRET`, issuer, audience and expiry.

Use `useFactory` for cases such as:

- Asynchronously constructing a client after configuration or secrets have loaded.
- Reading configuration from `ConfigService` before creating a provider or module.
- Awaiting resource discovery, credentials, migrations or another startup dependency.
- Building providers that vary by environment or require injected dependencies.

Do not use `useFactory` automatically for every provider. Constructors and lifecycle hooks are preferable when no injected or asynchronous setup is needed.

Database connections should be handled by the database provider, not by JWT or unrelated module factories:

- `PrismaService` owns its Prisma client and implements `OnModuleInit` for `$connect()` and `OnModuleDestroy` for `$disconnect()` when explicit startup connection is required.
- Prisma may establish a connection lazily on the first database operation, so a separate database factory is not required unless the application needs to guarantee a connection before startup completes.
- Shared database client creation can use a normal factory function such as `createPrismaClient(connectionString)` when it is not appropriate to construct the client directly in a Nest service.
- Feature services must continue to receive the database provider through constructor dependency injection.

### Request middleware

Use NestJS middleware for HTTP request/response-level behavior that must run before a route handler executes. Middleware operates at the transport boundary and can inspect or modify the incoming request and outgoing response.

Common middleware use cases include:

- Request, route and response logging
- Assigning request IDs or correlating trace metadata
- Authentication or authorization performed through framework-wide HTTP processing
- Parsing or transforming raw request bodies
- Cross-origin, security or compression headers
- Request timing and basic access metrics

Use guards instead of middleware for route authorization, role checks and ownership decisions; guards run in the Nest routing context and can access route metadata and `ExecutionContext`. Use exception filters for standardized error responses, and interceptors or service code for response transformation and business-operation behavior.

The application currently uses `LogMiddleware` for routing requests. `AppModule` applies it to all routes through `MiddlewareConsumer`, and the middleware logs the HTTP method, requested URL, response status code and elapsed time. Middleware logs should avoid secrets and sensitive payload fields such as passwords, authorization headers, idempotency details and private model data.

## 15. Stage 4 implementation status

- Open-Meteo destination search and forecast, Nager.Date v4 national holidays and Frankfurter v1 exchange-rate services are implemented and injectable by NestJS feature modules.
- The shared HTTP adapter validates the allowlisted provider origin, disables redirects, applies configured timeouts and retries, and returns safe errors. Normalized results include source metadata and effective currency-rate dates.
- Live calls verified Tokyo destination and weather data, cross-year holidays, current and historical exchange rates, same-currency conversion and unsupported request behavior.
- Build, lint, 56 unit tests and nine E2E tests pass. The [provider contracts and live verification](stage-4-public-apis.md) document exact endpoints and observed results.
- Stage 5 implemented authenticated trip and expense domain APIs using the existing Prisma and foreign exchange services.

## 16. Stage 5 implementation status

- All six trip and expense REST routes use the authenticated owner, validated DTOs and safe response mappings. Trip status uses the destination timezone, and lists use cursor pagination.
- Historical exchange rates, currency-aware half-up rounding, durable operation keys and PostgreSQL uniqueness constraints support reproducible and idempotent writes. Budget summaries aggregate stored amounts with daily and category totals.
- The live Frankfurter-to-PostgreSQL integration verified JPY 12,000 converted to USD 82.65 and an updated budget of USD 1,417.35 remaining. Concurrent idempotency and ownership are covered by real PostgreSQL E2E tests in the dedicated local test database.
- Build, lint, 73 unit tests and 14 E2E tests passed. The [Stage 5 REST API guide](stage-5-domain-apis.md) describes the verified contracts and fixture isolation.
- Stage 6 implemented authenticated conversations and execution history.

## 17. Stage 6 implementation status

- `POST /conversations` and `GET /conversations/:id/messages` support authenticated conversation creation and owner-scoped, ordered history. Request and response DTOs for the Stage 7 message-submission endpoint are defined.
- Transactional row locking and sequence allocation protect simultaneous turns. Durable idempotency keys, completed replays and version-fenced recovery of failed or expired latest turns preserve execution state.
- Assistant tool-call data, correlated TOOL messages and sanitized execution traces are persisted. Internal history can reconstruct completed turns and the specified active turn for model orchestration. Public history exposes safe summaries.
- PostgreSQL E2E and compiled-app restart verification passed, including durable tool-call correlation, concurrent claim behavior, cross-owner isolation and replay of completed turns. Build, lint, 85 unit tests and 20 E2E tests pass.
- The [Stage 6 conversation guide](stage-6-conversations.md) defines the storage service contracts and Stage 7 response DTO. Stage 7 connects DeepSeek, LangChain and the ten registered tools to the authenticated message submission route.

For the staged engineering tasks, dependencies, and completion criteria, see [todo.md](todo.md).

For setup, Docker Compose, Swagger and verification commands, see [local-development.md](local-development.md).



## 18. Stage 7 implementation status

- The authenticated `POST /conversations/:id/messages` endpoint uses ChatDeepSeek with the ten Zod-typed LangChain tools, a bounded execution loop and correlated persisted tool results.
- Existing public API and database services handle the actual operations. User-scoped queries, explicit write authorization and stable operation keys protect private data and prevent duplicate equivalent writes.
- A live compiled-app request returned an Open-Meteo destination and Frankfurter rate. A follow-up message created one trip in the isolated PostgreSQL database and replayed the same response when retried.
- Build, lint, 95 unit tests and 23 PostgreSQL E2E tests passed. See the [Stage 7 assistant guide](stage-7-assistant.md) for the endpoint, configuration and execution flow.


## 19. Stage 8 implementation status

**MVP complete.** The live Tokyo demo passed twice through a compiled NestJS application using actual DeepSeek, Open-Meteo, Nager.Date, Frankfurter and the isolated local PostgreSQL database. Interactive Swagger registration, login and bearer profile were also verified.

- Created an owned Tokyo trip with a USD 1,500.00 budget. A JPY 12,000 expense on December 19, 2026 used the actual December 18 reference rate (0.0061919 USD per JPY), yielding USD 74.30 spent and USD 1,425.70 remaining.
- Combined stored trip and budget data with current forecast and exchange-rate lookups. Restarted NestJS, compared stored trip, expense and history records, replayed the completed expense turn and successfully continued the conversation.
- Verified invalid inputs, location ambiguity, forecast limits, provider retries and partial failure, historical FX failure atomicity, safe concurrent retries, ownership and call correlation.
- Build and lint passed, as did 98 unit tests and 25 PostgreSQL E2E tests. Temporary demo records were cleaned up.
- The [Stage 8 demo guide](stage-8-demo.md) describes the verified results, manual Swagger sequence, provider limitations and repeatable [live verification script](../scripts/live-demo.cjs).
