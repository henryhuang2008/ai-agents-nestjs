# Public API MCP — TODO

MVP implementation and verification are complete. See the stage checklists and verification notes below.

The [implementation plan](docs/implementation-plan.md) defines the architecture, module responsibilities, contracts, and stage exit criteria. Check off a task after its implementation and verification are complete.

## Stage 0 — Dependency and provider verification

- [x] Verify the Node.js runtime and published NestJS 12.3.0+ packages.
- [x] Verify compatible versions of NestJS NodeAdapter and `@nestjs` packages.
- [x] Verify MCP SDK v2 and `@langchain/mcp-adapters` v2 package compatibility.
- [x] Confirm documented Streamable HTTP and SSE support across the server and client libraries.
- [x] Check LangChain, LangGraph, Zod and DeepSeek peer and runtime requirements.
- [x] Identify a published DeepSeek model that supports tool calling (`deepseek-v4-pro`, per the DeepSeek tool-calling guide).
- [x] Confirm country lookup endpoint and response fields. REST Countries v3.1 was deprecated, and the keyless API Countries endpoint returned the expected fields.
- [x] Confirm Nager.Date public holiday endpoint, coverage and response fields using Japan in 2027.
- [x] Review `AGENTS.md` before starting implementation.

**Checkpoint completed:** dependency and API contracts confirmed. Live tool-calling verification is tracked in Stage 4.

## Stage 1 — NestJS foundation

- [x] Scaffold the NestJS project with TypeScript and NodeAdapter.
- [x] Install and lock the verified dependencies.
- [x] Configure Jest, ESLint, and development/build/start scripts.
- [x] Add global `ConfigModule` and configuration validation.
- [x] Add `.env.example` and exclude the real `.env` from version control.
- [x] Configure local server binding at `127.0.0.1:3000`.
- [x] Configure global `ValidationPipe` and Swagger documentation.
- [x] Create the `@Public()` route metadata decorator.
- [x] Create `PublicApisModule`, `McpModule` and `ChatModule`.
- [x] Verify the development server starts locally.
- [x] Run `npm run build` and `npm run lint`.

**Checkpoint completed:** NestJS foundation starts successfully.

## Stage 2 — Public API integrations

### Shared HTTP client library

- [x] Create `src/common/http-client/` with an injectable `HttpClientService` and exported `HttpClientModule`.
- [x] Implement a reusable typed `getJson` method using native Node.js `fetch` and a caller-supplied Zod response schema.
- [x] Read the shared `HTTP_TIMEOUT_MS` configuration (default 10000 milliseconds) through `ConfigService`.
- [x] Apply request timeouts, reject redirects and limit response sizes.
- [x] Check HTTP statuses, decode JSON and validate responses.
- [x] Define `HttpClientError` for network, timeout, upstream status and invalid response failures.
- [x] Test success, non-2xx status, rate limiting, timeout, malformed JSON, schema validation and response-size limits with mocked `fetch`.
- [x] Import `HttpClientModule` into `PublicApisModule`.

### API Countries

- [x] Create `CountriesService`.
- [x] Inject and use the shared `HttpClientService`.
- [x] Implement country lookup by name and request the needed fields.
- [x] Normalize the country name, ISO alpha-2 code, capital, region, population and currencies.
- [x] Return country candidates for ambiguous matches and handle no matches.
- [x] Include source information in the result.
- [x] Add focused unit tests with the mocked shared HTTP client.

### Nager.Date

- [x] Create `HolidaysService`.
- [x] Inject and use the shared `HttpClientService`.
- [x] Accept a validated ISO alpha-2 country code and a four-digit year.
- [x] Request public holidays from the verified provider endpoint.
- [x] Normalize holiday details and include source information.
- [x] Handle unsupported countries and empty results.
- [x] Add focused unit tests with the mocked shared HTTP client.

### Common API behavior

- [x] Construct request URLs using fixed provider hosts and encoded inputs.
- [x] Define Zod response schemas for both providers.
- [x] Translate shared HTTP client errors into clear provider and MCP tool errors.
- [x] Verify expected results and provider errors in unit tests.

**Checkpoint completed:** both public API services use the shared HTTP client and work with typed inputs, structured outputs and recoverable errors.

## Stage 3 — MCP server and SSE transport

- [x] Create the MCP server in `McpModule` using the official TypeScript SDK.
- [x] Use `McpServer.registerTool()` to register `get_country` with its description, Zod input schema and read-only annotation.
- [x] Use `McpServer.registerTool()` to register `get_public_holidays` with its description, Zod input schema and read-only annotation.
- [x] Centralize registration in `McpService` for each server instance.
- [x] Delegate tool execution to the public API services.
- [x] Return structured tool results and explicit MCP tool errors.
- [x] Integrate the Node.js Streamable HTTP transport with NestJS NodeAdapter.
- [x] Expose `/mcp` and enable SSE responses.
- [x] Mark the local MCP endpoint as intentionally public.
- [x] Apply Host and Origin validation for the local MCP endpoint.
- [x] Confirm the SDK's supported HTTP methods and response content negotiation.
- [x] Verify request-body parsing, stream disposal and transport cleanup.
- [x] Add protocol E2E tests for tool discovery, tool calls, invalid arguments and SSE responses.
- [x] Check sequential and concurrent MCP requests.
- [x] Connect MCP Inspector using `http://127.0.0.1:3000/mcp` (CLI release 1.0.0, compatible with Node.js 22.20.0).
- [x] Discover both tools and invoke them independently of DeepSeek.

**Checkpoint completed:** MCP clients can discover and call both public API tools through Streamable HTTP with SSE. Inspector CLI discovery and both live tool calls succeeded.

## Stage 4 — LangChain and DeepSeek

- [x] Configure `MCP_SERVER_URL`, `DEEPSEEK_API_KEY` and `DEEPSEEK_MODEL` through `ConfigService`.
- [x] Initialize `MCPAdapter` against the MCP server and discover the tools after the server starts.
- [x] Configure `ChatDeepSeek` with the verified tool-capable model.
- [x] Create the LangChain agent with MCP-backed tools.
- [x] Add instructions for selecting the correct tool, asking for missing data and using tool results as evidence.
- [x] Support chained execution from country lookup to public holiday lookup.
- [x] Derive response sources from successful tool results.
- [x] Limit agent steps and request duration.
- [x] Handle missing credentials, model failures and MCP connection errors.
- [x] Close the MCP client when the application shuts down.
- [x] Add focused unit tests with a mocked model and adapter.
- [x] Run a live DeepSeek tool-calling smoke test with a configured API key.

**Checkpoint completed:** the DeepSeek-powered agent can select and execute the MCP tools and answer from their returned data. A live combined question returned both country and holiday sources.

## Stage 5 — REST chat endpoint

- [x] Create validated `ChatRequestDto` with a non-empty message.
- [x] Create `ChatResponseDto` for `answer` and `sources`.
- [x] Implement the thin chat controller with `POST /chat`.
- [x] Mark the local-only public route as intentionally public.
- [x] Delegate agent execution to `ChatService`.
- [x] Add Swagger tags, operation details, property descriptions, examples and response decorators.
- [x] Handle invalid DTOs and model/tool unavailability with appropriate HTTP status codes.
- [x] Add Supertest E2E tests for success, invalid input, missing model configuration and service failures.
- [x] Test the endpoint through Swagger or a REST client.

**Checkpoint completed:** `/chat` returns a valid JSON answer and sources.

## Stage 6 — Final verification and documentation

- [x] Run focused unit tests (`npm run test -- <test-file>`) for changed features.
- [x] Run `npm run test`.
- [x] Run `npm run build`.
- [x] Run `npm run lint`.
- [x] Run `npm run test:e2e`.
- [x] Check SSE response behavior and both tools in MCP Inspector.
- [x] Verify direct MCP tool execution works when a DeepSeek key is absent.
- [x] Verify country-only, holiday-only and combined questions through `/chat` with the live model.
- [x] Verify incomplete and ambiguous questions are handled clearly (live model requested country/year and clarified Congo's two matches).
- [x] Record skipped or blocked live checks and their specific reasons.
- [x] Create `docs/local-development.md` covering installation, configuration, startup, Swagger, MCP Inspector, sample calls and troubleshooting.
- [x] Review the finished application against the implementation plan and `AGENTS.md`.
- [x] Update this checklist with actual completion status.

**Checkpoint completed:** the MVP is documented and reproducible, with automated and live checks completed.

Verification notes

- NestJS 12.7.3 with NodeAdapter, MCP SDK server 2.6.0, LangChain 1.6.13 and MCP Adapter 2.0.3 were installed and locked.
- REST Countries v3.1 was retired. The two-tool implementation uses API Countries at its canonical `countries.dev` host and Nager.Date.
- Direct MCP calls worked with DeepSeek credentials disabled. The live DeepSeek model returned both sources for a combined country and holiday question.
- Inspector 1.0.0 CLI was used because the latest release requires a newer Node.js version than the installed runtime. Tool discovery and both calls exited successfully.
- No MVP verification checks remain blocked.

## Deferred improvements

The following features can be evaluated after the MVP is working.

- [ ] Add additional public API tools.
- [ ] Import and search the Public APIs catalog.
- [ ] Add persistent conversation history using Prisma and PostgreSQL.
- [ ] Add caching and application-level rate limiting if usage warrants it.
- [ ] Design authenticated remote access and deployment.
- [ ] Publish the MCP server to the public MCP Registry if a public release is desired.
- [ ] Add a chat frontend or chat response streaming.
