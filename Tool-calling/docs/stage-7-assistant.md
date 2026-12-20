# Stage 7 — DeepSeek and LangChain tool orchestration

For a step-by-step code walkthrough of the registry, model binding, `AIMessage`, `ToolMessage`, execution loop and database persistence, see the [LangChain tool-calling flow guide](langchain-tool-calling-flow.md).

## Message submission

After registering and logging in, create a conversation with `POST /conversations`. Send a message through the following endpoint with its returned UUID, your JWT and a unique idempotency key.

```http
POST /conversations/{conversationId}/messages
Authorization: Bearer <accessToken>
Idempotency-Key: tokyo-planning-001
Content-Type: application/json

{"content":"Find Tokyo, Japan and check the latest USD to JPY reference exchange rate."}
```

The 201 response includes the conversation and turn UUIDs, the user and assistant message UUIDs, `reply`, `sources` and `toolTrace`. Reuse the same key and content to retry a request. A completed retry returns the stored response; conflicting input or a concurrent active turn returns 409. The conversation history endpoint exposes safe traces in sequence order.

The existing Swagger UI at [http://localhost:3000/docs](http://localhost:3000/docs) documents this endpoint and its request and response fields.

## Stack and configuration

- `@langchain/deepseek` 1.1.31, `@langchain/core` 1.5.6 and Zod 4.6.7
- NestJS feature modules, PostgreSQL and Prisma domain services
- DeepSeek model configured by `DEEPSEEK_MODEL` (default `deepseek-flash`). Set `DEEPSEEK_API_KEY` in your private environment or .env file.
- `TOOL_MAX_ITERATIONS` limits the number of tool-call batches (default 8), with at most 10 calls per batch and one final model invocation with tool calling disabled.

The model uses DeepSeek's non-thinking mode so saved standard LangChain messages can be reconstructed across application restarts. The adapter maps upstream model failures to HTTP 503.

## Tool registry

| Tool | Backend |
|---|---|
| search_destinations | Open-Meteo geocoding |
| get_weather_forecast | Open-Meteo forecast |
| get_public_holidays | Nager.Date |
| get_exchange_rate | Frankfurter or same-currency calculation |
| list_trips | PostgreSQL, authenticated owner's trips |
| get_trip | PostgreSQL, owned trip |
| create_trip | PostgreSQL, validated trip creation |
| record_expense | PostgreSQL, owned trip and historical Frankfurter reference rate |
| get_trip_expenses | PostgreSQL, owned trip expenses |
| get_trip_summary | PostgreSQL, deterministic budget summary |

Public API tools provide result data and source metadata. Database tools reuse the same ownership checks, DTO-compatible inputs, money normalization and idempotent persistence as the REST services.

## Execution flow

1. Claim or replay the authenticated turn using the existing PostgreSQL storage service.
2. Bind the ten LangChain tools to ChatDeepSeek and rebuild the model history using HumanMessage, AIMessage and ToolMessage.
3. Validate each structured tool call, persist its sanitized arguments and create pending execution traces.
4. Execute consecutive independent reads concurrently. Execute writes in call order and finish preceding reads before each write. The next model invocation can resolve dependencies using previous results.
5. Persist the result and trace atomically. Rebuild tool messages in the original call order, correlating each using its tool call ID.
6. Invoke DeepSeek again until it returns a final answer or reaches the configured tool-batch limit. Persist the answer and return the response.

Unknown tools, invalid arguments, ownership failures, provider errors and unauthorized write attempts yield structured errors for the model. Malformed model messages and requests exceeding the hard limit fail the turn with a recoverable HTTP error. Pending or interrupted executions are resumed on retry using the Stage 6 lease and trace state.

## Write authorization and idempotency

The latest user message must include a clear direct request to save a trip or record an expense. Examples include:

- Create a trip to Tokyo from January 10 to 14, 2027 with a USD 1000 budget.
- Record an expense of 1200 JPY for dinner yesterday in my Tokyo trip.

The server applies a conservative English command gate and a per-action allowance, independent of the model. Ambiguous or indirect wording may require a clearer explicit request. The model has no user ID or idempotency-key argument. The server derives each operation key from the conversation turn, tool name and normalized domain values. Repeated equivalent operations within a turn reuse the same durable write key.

An expense result includes the provider source from a new conversion. If a previous write is recovered after interruption, the stored amount, rate and effective date are reused; its original retrieval timestamp may be unavailable.

## Live verification

A request through the compiled app used actual DeepSeek to call Open-Meteo geocoding and Frankfurter in one turn, returning the Tokyo coordinates and the reference rate of 161.5 JPY per USD effective December 18, 2026. A follow-up direct save request used the recorded conversation context to create a single trip in the isolated PostgreSQL test database. Replaying its idempotency key returned the same assistant message ID. The temporary test account and trip were removed.

The DeepSeek adapter also passed a direct protocol probe with a structured call, correlated ToolMessage and final-only invocation.

## Automated verification

- Build and lint passed.
- 95 unit tests across 17 suites passed.
- 23 E2E tests across 5 suites passed with the dedicated local PostgreSQL test database.
- The new E2E tests exercised authenticated submission, unknown tools and invalid arguments, matching tool-call IDs, explicit write authorization, equivalent write deduplication, completed replay and the forced final response at the configured iteration limit.
