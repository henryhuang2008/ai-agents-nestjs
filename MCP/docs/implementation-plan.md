# Public API MCP — Implementation Plan

## 1. Goal and scope

Build a small NestJS application that lets a DeepSeek-powered LangChain agent discover and call public API tools through the Model Context Protocol (MCP).

The MVP integrates two keyless, read-only APIs. The [Public APIs catalog](https://github.com/public-apis/public-apis) inspired the initial selection. During implementation, REST Countries v3.1 returned a deprecation response and its replacement requires migration to an API key. API Countries was verified as a keyless replacement with equivalent country fields.

| Provider | MCP tool | Purpose |
| --- | --- | --- |
| [API Countries](https://countries.dev/) | `get_country` | Find country information, including its two-letter country code. |
| [Nager.Date](https://date.nager.at/) | `get_public_holidays` | List public holidays for a country and year. |

Future enhancements can include more provider integrations, a searchable API catalog, PostgreSQL and Prisma, Redis caching, conversation history, authentication, a frontend, and publishing the server to the public MCP Registry.

## 2. Architecture

Run one NestJS application locally with two HTTP endpoints. The LangChain agent acts as an MCP client and uses the same application's MCP server over HTTP.

```mermaid
flowchart LR
    User[User or REST client] -->|POST /chat| Chat[NestJS Chat Module]
    Chat --> Agent[LangChain Agent]
    Agent <-->|Model inference| DeepSeek[DeepSeek]
    Agent <--> Client[LangChain MCP Adapter]
    Client <-->|Streamable HTTP / SSE| Server[NestJS MCP Module]
    Inspector[MCP Inspector or compatible client] <-->|Streamable HTTP / SSE| Server
    Server --> Providers[Public APIs Module]
    Providers --> Http[Shared HTTP Client]
    Http --> Countries[API Countries]
    Http --> Holidays[Nager.Date]
```

### MCP transport

- Use the standard MCP Streamable HTTP transport at `http://127.0.0.1:3000/mcp`.
- Configure the transport to support SSE (`Content-Type: text/event-stream`) for MCP responses and let the SDK handle JSON-RPC messages, content negotiation, and protocol errors.
- Use a stateless transport for the initial read-only tools. The MCP client can send requests to `POST /mcp` and receive streamed results on the response. A standalone `GET /mcp` event stream is optional under the protocol and can return `405 Method Not Allowed` if unsupported. Follow the chosen SDK's method handling.
- Use the SDK's Node.js HTTP adapter with NestJS NodeAdapter. Pass the parsed request body to the SDK when NestJS has already consumed the incoming stream. Let the SDK validate the MCP protocol envelope and keep REST DTO validation on `/chat`.
- Ensure response streaming and transport cleanup work correctly.
- Use a standard JSON request and response for `POST /chat`.
- Bind the application to loopback for local development and use the SDK's Host and Origin validation helpers as appropriate.

References and SDK compatibility guidance are available in the [MCP specification](https://modelcontextprotocol.io/specification/2026-07-28) and the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk).

### Technology choices

| Component | Proposed technology |
| --- | --- |
| Runtime | Node.js and TypeScript. The workspace currently has Node.js v22.20.0. |
| Application | NestJS 12.3.0 or later, with compatible `@nestjs` core packages and `@nestjs/platform-node`, per `AGENTS.md` |
| MCP server | MCP TypeScript SDK v2 (`@modelcontextprotocol/server`, `@modelcontextprotocol/node`) |
| MCP client | `@langchain/mcp-adapters` v2, using `MCPAdapter` |
| Agent | `langchain`, `@langchain/core`, `@langchain/langgraph`, using `createAgent` |
| Model | `@langchain/deepseek`, using `ChatDeepSeek` with a configurable tool-capable model |
| Schemas | Zod for MCP inputs and class-validator/class-transformer for REST DTOs |
| HTTP requests | Shared `HttpClientModule` built on Node.js `fetch` |
| Documentation | Swagger/OpenAPI for the REST API and MCP Inspector for the MCP tools |
| Tests | Jest, Supertest, and the MCP Inspector |

Check registry availability, peer dependencies and Node.js version requirements before scaffolding. Pin a compatible set of published packages in the lockfile. If a required NestJS package or version is unavailable, resolve that with the project owner before choosing a different framework version or adapter.

The MCP SDK currently documents separate v2 server and client packages. The LangChain adapter and DeepSeek integration document the agent and model interfaces above. [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) · [LangChain MCP Adapter](https://github.com/langchain-ai/langchainjs/tree/main/libs/langchain-mcp-adapters) · [LangChain DeepSeek integration](https://github.com/langchain-ai/langchainjs/tree/main/libs/providers/langchain-deepseek)

## 3. Proposed module structure

```text
src/
  main.ts
  app.module.ts
  common/
    decorators/
      public.decorator.ts
    http-client/
      http-client.module.ts
      http-client.service.ts
      http-client.service.spec.ts
      http-client.error.ts
  public-apis/
    public-apis.module.ts
    countries.service.ts
    countries.service.spec.ts
    holidays.service.ts
    holidays.service.spec.ts
  mcp/
    mcp.module.ts
    mcp.controller.ts
    mcp.service.ts
  chat/
    chat.module.ts
    chat.controller.ts
    chat.service.ts
    chat.service.spec.ts
    dto/
      chat-request.dto.ts
      chat-response.dto.ts
test/
  mcp.e2e-spec.ts
  chat.e2e-spec.ts
docs/
  implementation-plan.md
  local-development.md
todo.md
.env.example
```

- `HttpClientModule` exports an injectable HTTP client for use by modules that make external API requests.
- `PublicApisModule` imports `HttpClientModule` and provides the country and holiday services, which handle provider-specific URLs, response schemas, normalization and domain errors.
- `McpModule` registers the two tools using the official SDK's `McpServer.registerTool()` method and delegates their handlers to the public API services.
- `ChatModule` connects the LangChain adapter to `/mcp`, initializes `ChatDeepSeek`, runs the agent, and provides the REST chat endpoint.
- `AppModule` imports the feature modules and configures shared application settings. Module dependencies stay one-directional.

### Shared HTTP client library

Create the reusable client under `src/common/http-client/` as a NestJS module. Both public API services inject `HttpClientService` through their constructors. Future feature modules can import `HttpClientModule` to reuse it.

```mermaid
flowchart LR
    Countries[CountriesService] --> Client[HttpClientService]
    Holidays[HolidaysService] --> Client
    Client --> Fetch[Node.js fetch]
    Fetch --> External[External APIs]
```

Start with a JSON GET method, since both MVP providers are read-only. A provider supplies a validated `URL` and a Zod response schema. The client returns the parsed, schema-validated data.

Proposed interface

```typescript
getJson<T>(url: URL, schema: z.ZodType<T>): Promise<T>;
```

| Shared client responsibility | Provider service responsibility |
| --- | --- |
| Execute the HTTP request with the native `fetch` API. | Build the endpoint using the fixed provider host and validated arguments. |
| Apply the common request timeout and response-size limit. | Define the expected provider response schema. |
| Check HTTP status, decode JSON and validate it against the supplied schema. | Normalize provider data into the MCP tool's domain result. |
| Raise a consistent `HttpClientError` for network, timeout, non-2xx and invalid response failures. | Translate applicable upstream statuses into domain errors such as unsupported country or no matches. |

The client defaults to a 10-second timeout and rejects redirects and oversized responses. Keep the MVP free of automatic retries so each invocation has a predictable request budget. The MCP SDK and LangChain adapter manage their own protocol and model connections.

Test the shared client with mocked `fetch` responses, including success, non-2xx status, rate limit, timeout, malformed JSON, invalid schema and excessive response size. Mock `HttpClientService` in provider service unit tests to test their domain behavior independently.

## 4. Tool contracts

### `get_country`

Look up a country by name using API Countries. Its output includes the two-letter code required by the holidays tool.

| Input field | Type | Example |
| --- | --- | --- |
| `name` | Non-empty string | `Japan` |

Expected output fields include common name, ISO alpha-2 country code, capital, region, population, currency codes, and source information. Return matching countries when a name is ambiguous so the agent can ask for clarification.

Verified upstream request.

```http
GET https://countries.dev/countries/name/Japan
```

### `get_public_holidays`

List the national public holidays available from Nager.Date for a specified country and year.

| Input field | Type | Example |
| --- | --- | --- |
| `countryCode` | ISO alpha-2 country code | `JP` |
| `year` | Four-digit integer | `2027` |

The result includes the requested year and country code, holiday date, English name, local name, any relevant national or regional information provided by the API, and the source. An unsupported country or year should produce an understandable tool error.

Candidate upstream request.

```http
GET https://date.nager.at/api/v3/PublicHolidays/2027/JP
```

### Common tool behavior

- Use `McpServer.registerTool(name, definition, handler)` from `@modelcontextprotocol/server` to register each tool with its description, Zod input schema and read-only annotation. Centralize tool registration in `McpService` and apply it to each new server instance used by the stateless transport.
- The registered tools are discoverable by LangChain and other MCP clients through `tools/list`. Clients invoke them through `tools/call`.
- Construct requests from validated arguments and fixed provider hosts, using encoded path parameters.
- Normalize provider responses into compact, structured MCP results with source URLs. Handle empty or ambiguous results explicitly.
- Use the shared HTTP client for timeouts, non-2xx responses, rate limits and malformed payload handling. Translate client failures into recoverable MCP tool errors.
- Treat external response content as data. Keep credentials and internal error details out of the tool responses.

## 5. REST chat endpoint

`POST /chat` accepts a single natural-language message and returns the final agent answer. Each request runs an independent conversation for the MVP.

Example request

```json
{
  "message": "What public holidays does Japan have in 2027? Also tell me its capital."
}
```

Example response shape, with illustrative content

```json
{
  "answer": "Japan's capital is Tokyo. Here are the public holidays for 2027...",
  "sources": [
    {
      "provider": "API Countries",
      "url": "https://countries.dev/countries/name/Japan"
    },
    {
      "provider": "Nager.Date",
      "url": "https://date.nager.at/"
    }
  ]
}
```

The chat service should derive the sources from successful tool results and pass the relevant data to the agent. Validate the input DTO with the global `ValidationPipe`, document the route and DTOs in Swagger, and return a clear error when the model or tool service is unavailable. The local-only endpoints are intentionally public and should be marked with `@Public()` per `AGENTS.md`. Public network deployment would require a separate access-control design.

## 6. Configuration

Read settings through NestJS `ConfigService` and document them in `.env.example`.

| Setting | Example | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Local server bind address |
| `PORT` | `3000` | NestJS HTTP port |
| `HTTP_TIMEOUT_MS` | `10000` | Default timeout for shared public API HTTP requests |
| `MCP_SERVER_URL` | `http://127.0.0.1:3000/mcp` | MCP client endpoint, derived from local settings by default |
| `DEEPSEEK_API_KEY` | *(empty in example)* | Required to use the live chat agent |
| `DEEPSEEK_MODEL` | `deepseek-v4-pro` | Published DeepSeek model with verified tool-calling support |

Allow the MCP server to start and respond to direct clients without a DeepSeek credential. The chat endpoint should report that the model is unavailable when the required model configuration is missing. Store real keys in the local `.env` file and exclude it from version control.

## 7. Implementation stages

### Stage 0 — Dependency and provider verification

1. Check published NestJS, MCP SDK, LangChain and DeepSeek package versions, their runtime requirements, and peer dependencies.
2. Confirm the selected MCP server and LangChain adapter interoperate using Streamable HTTP with SSE.
3. Verify the two provider endpoint contracts and response shapes using their documentation or sample requests.
4. Select a configurable DeepSeek model with verified tool-calling support.

**Exit criteria:** compatible dependency versions and provider contracts are identified before scaffolding.

### Stage 1 — NestJS foundation

1. Initialize the project with NestJS NodeAdapter, TypeScript, Jest and ESLint.
2. Configure `ConfigModule`, environment validation, `ValidationPipe` and Swagger.
3. Add `.env.example`, `.gitignore`, scripts, the public-route metadata decorator and the three feature modules.
4. Confirm startup, build and lint succeed on the local runtime.

**Exit criteria:** the application starts at `127.0.0.1:3000` and the foundational checks pass.

### Stage 2 — Public API services

1. Implement `HttpClientModule`, `HttpClientService` and `HttpClientError` with JSON GET, request timeout, response-size limit, status checking and response schema validation.
2. Add focused unit tests for the shared client with mocked `fetch` responses.
3. Implement `CountriesService` with country name lookup and normalized results, using the shared client.
4. Implement `HolidaysService` with country/year lookup and normalized results, using the shared client.
5. Add Jest tests with a mocked shared client covering success, ambiguity, no matches and unsupported inputs. Verify consistent domain and transport error mapping.

**Exit criteria:** both services reuse the shared HTTP client, return validated and compact data, and pass focused unit tests without requiring live providers.

### Stage 3 — MCP server and SSE transport

1. Create the MCP server using the official TypeScript SDK and register both tools with their schemas through `McpServer.registerTool()`.
2. Expose `/mcp` through NestJS NodeAdapter and connect the Streamable HTTP transport.
3. Configure and verify SSE responses and the SDK's supported HTTP methods.
4. Verify tool discovery (`tools/list`) and execution (`tools/call`) over the transport.
5. Test invalid arguments, tool errors, sequential and concurrent requests, and request/transport cleanup.
6. Exercise the server independently using MCP Inspector.

**Exit criteria:** an MCP client can discover and call both tools over `/mcp`, and the transport produces a valid SSE response.

### Stage 4 — LangChain and DeepSeek agent

1. Connect `MCPAdapter` to the configured MCP URL and discover tools through the protocol.
2. Initialize `ChatDeepSeek` using `ConfigService` and the selected tool-capable model.
3. Build a LangChain agent with `createAgent` and the discovered MCP tools.
4. Define agent instructions for requesting missing parameters, citing tool results and reporting provider failures.
5. Limit agent steps and overall request duration. Initialize the MCP client once the HTTP listener is ready (or lazily on first use), and close it on shutdown.
6. Test model/agent error handling using mocks and run a live tool-calling smoke test with a configured DeepSeek key.

**Exit criteria:** the agent discovers MCP tools, calls the appropriate tool or tools, and returns a final grounded answer. A multi-tool request demonstrates the country code obtained from `get_country` being used by `get_public_holidays`.

### Stage 5 — REST chat endpoint

1. Create the request and response DTOs and a thin chat controller.
2. Implement `POST /chat` with request validation, source collection and appropriate HTTP error responses.
3. Document the endpoint and response types with Swagger decorators.
4. Add Supertest E2E coverage with a mocked agent/model for successful responses, invalid requests and service failures.

**Exit criteria:** a client can submit a question and receive a valid JSON response with an answer and sources. Swagger describes the public contract.

### Stage 6 — End-to-end verification and developer documentation

1. Run focused unit tests for each feature and the full unit test suite.
2. Run `npm run build`, `npm run lint`, and `npm run test:e2e`.
3. Test both MCP tools directly with MCP Inspector, including SSE responses and errors.
4. With a configured DeepSeek key and network access, test a country question, a holiday question and the combined example through `/chat`.
5. Write `docs/local-development.md` with setup commands, sample requests, environment variables, MCP Inspector connection instructions and troubleshooting.
6. Record any live checks blocked by missing credentials or network access.

**Exit criteria:** the completed MVP is reproducible from the documented local setup and all available checks pass. Any unverified live behavior is clearly recorded.

## 8. Expected demonstrations

| User question | Expected tool behavior |
| --- | --- |
| What is the capital and currency of Canada? | `get_country` for Canada. |
| List the public holidays in the US in 2027. | `get_public_holidays` with `US` and `2027`. |
| Find Japan's capital and public holidays in 2027. | `get_country`, followed by `get_public_holidays` using the returned `JP` code. |
| Show me the public holidays. | Ask for the country and year before calling a tool. |

The stage-by-stage work checklist is tracked in [todo.md](../todo.md).
