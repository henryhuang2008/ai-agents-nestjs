# LangChain tool calling in Travel Companion

This guide follows an authenticated chat request through DeepSeek, LangChain, the registered NestJS tools, the public APIs and PostgreSQL database. Code excerpts are taken from the current project. Some omit surrounding code to focus on the relevant step. Example call IDs and response IDs are illustrative.

**Reading guide**

- [Architecture and sequence diagram](#1-understand-the-architecture)
- [Define and register a LangChain tool](#2-define-a-tools-input-using-zod)
- [Follow a request through binding, invocation and execution](#4-receive-a-user-message-and-claim-the-turn)
- [Return the result to DeepSeek](#9-persist-the-result-and-reconstruct-a-matching-toolmessage)
- [Use database tools and authorize writes](#12-use-a-postgresql-read-tool)
- [Handle errors and try the workflow](#14-handle-tool-errors-limits-and-retries)

## 1. Understand the architecture

A tool is a named function with a description and structured input schema. DeepSeek can request that function when it needs information or an action. LangChain.js provides the tool and message interfaces. The NestJS application owns validation, execution, authorization, persistence and the model invocation loop.

| Component | Responsibility |
| --- | --- |
| DeepSeek (`ChatDeepSeek`) | Selects tools, produces structured arguments and generates the final answer. |
| LangChain.js | Describes tools, represents model responses and invokes registered functions. |
| NestJS | Validates and authorizes requested operations, runs domain services and controls the execution loop. |
| PostgreSQL | Stores trips, expenses, conversations, messages and execution traces. |

This project uses `@langchain/deepseek` 1.1.31, `@langchain/core` 1.5.6 and Zod 4.6.7. The configured default model is `deepseek-flash`.

### Main source files

| File | Responsibility |
| --- | --- |
| [assistant.controller.ts](../src/assistant/assistant.controller.ts) | Authenticated message endpoint |
| [assistant.module.ts](../src/assistant/assistant.module.ts) | NestJS dependency injection |
| [assistant.service.ts](../src/assistant/assistant.service.ts) | Tool-calling orchestration |
| [assistant-model.service.ts](../src/assistant/model/assistant-model.service.ts) | DeepSeek configuration and binding |
| [assistant-prompt.ts](../src/assistant/model/assistant-prompt.ts) | System instructions |
| [assistant-tools.schemas.ts](../src/assistant/tools/assistant-tools.schemas.ts) | Zod argument and result schemas |
| [assistant-tools.service.ts](../src/assistant/tools/assistant-tools.service.ts) | LangChain tools and domain-service callbacks |
| [write-intent.ts](../src/assistant/tools/write-intent.ts) | Write authorization |
| [assistant-messages.ts](../src/assistant/messages/assistant-messages.ts) | Reconstructs LangChain messages from stored history |
| [conversation-turns.service.ts](../src/conversations/turns/conversation-turns.service.ts) | Turn claims, tool traces, persistence and replay |

### The execution sequence

```mermaid
sequenceDiagram
    actor U as Traveler
    participant C as AssistantController
    participant A as AssistantService
    participant P as PostgreSQL
    participant M as ChatDeepSeek
    participant T as Domain tools

    U->>C: POST /conversations/:id/messages
    C->>A: sendMessage(userId, conversationId, dto, key)
    A->>P: Claim turn and persist USER message
    A->>T: Build owner-scoped registry
    loop Each model invocation
        A->>P: Load conversation history
        A->>M: invoke(messages) with bound tools
        M-->>A: AIMessage
        alt Tool calls requested
            A->>P: Persist ASSISTANT calls and pending traces
            A->>T: Validate and execute authorized calls
            T-->>A: API or database result
            A->>P: Persist TOOL messages and trace statuses
        else Final text returned
            A->>P: Persist final answer and complete turn
        end
    end
    A-->>C: Reply, sources and tool trace
    C-->>U: HTTP 201
```

## 2. Define a tool's input using Zod

The exchange-rate tool is a useful first example. Its schema describes the currencies and optional historical date. The same schema is used when exposing the tool to DeepSeek and validating its requested arguments.

From [assistant-tools.schemas.ts](../src/assistant/tools/assistant-tools.schemas.ts):

```ts
export const getExchangeRateSchema = z
  .object({
    base: currency.describe('Original currency, e.g. JPY'),
    quote: currency.describe('Target currency, e.g. USD'),
    date: date
      .nullish()
      .describe('Historical date, or null/omitted for latest available rate'),
  })
  .strict();
```

The shared currency schema checks supported three-letter ISO codes. The date schema uses `z.iso.date()`, and strict validation rejects additional properties.

Valid arguments for the latest reference rate:

```json
{
  "base": "USD",
  "quote": "JPY"
}
```

Adding `"date": "2026-12-19"` requests a historical rate. A missing or null date selects the latest available rate.

## 3. Register a LangChain tool with tool()

`AssistantToolsService` has a generic `register()` helper that creates a structured LangChain tool. Its `run` argument is the async function supplied by each tool registration.

From [assistant-tools.service.ts](../src/assistant/tools/assistant-tools.service.ts):

```ts
const binding: StructuredToolInterface = tool(
  async (args: z.output<S>) => {
    const result = await run(args);
    return JSON.stringify({
      ok: true,
      data: result.data,
      sources: result.sources ?? [],
    });
  },
  { name, description, schema },
);
```

- `name` identifies the function in the model response.
- `description` explains when to call it.
- `schema` defines valid arguments.
- The async callback executes the domain operation and serializes its result.

The helper returns the binding along with application-level methods used by the orchestrator. The following are two properties of that returned object.

```ts
validate: (args) => schema.safeParse(args).success,
invoke: async (args) => {
  const result: unknown = await binding.invoke(schema.parse(args));
  if (typeof result !== 'string') throw new Error('Unexpected tool output');
  return schemas.toolResultSchema.parse(JSON.parse(result));
},
```

The registered exchange-rate function supplies the actual service callback:

```ts
register(
  'get_exchange_rate',
  'Get a historical or latest reference exchange rate.',
  schemas.getExchangeRateSchema,
  async (args) => {
    const data = await this.exchangeRates.getRate(args);
    return { data, sources: [data.source] };
  },
),
```

NestJS injects `ExchangeRatesService` into the registry service. LangChain calls the callback when the orchestrator invokes this registered tool.

The method `forTurn(userId, turnId)` registers all ten tools and returns a map indexed by their names:

```ts
return new Map(entries.map((entry) => [entry.binding.name, entry]));
```

| Registered tool | Type | Domain service |
| --- | --- | --- |
| `search_destinations` | Read | `DestinationsService.search()` |
| `get_weather_forecast` | Read | `WeatherService.getForecast()` |
| `get_public_holidays` | Read | `HolidaysService.getPublicHolidays()` |
| `get_exchange_rate` | Read | `ExchangeRatesService.getRate()` |
| `list_trips` | Read | `TripsService.listTrips()` |
| `get_trip` | Read | `TripsService.getTrip()` |
| `get_trip_expenses` | Read | `ExpensesService.listExpenses()` |
| `get_trip_summary` | Read | `TripsService.getTripSummary()` |
| `create_trip` | Write | `TripsService.createTrip()` |
| `record_expense` | Write | `ExpensesService.createExpenseWithSource()` |

## 4. Receive a user message and claim the turn

After registration and JWT login, the client creates a conversation with `POST /conversations` and sends a message to its returned conversation UUID.

```http
POST /conversations/{conversationId}/messages
Authorization: Bearer <accessToken>
Idempotency-Key: fx-demo-001
Content-Type: application/json

{"content":"What is the latest USD to JPY reference exchange rate?"}
```

The controller is protected by `JwtAuthGuard` and `RolesGuard`. It gets the authenticated identity from `@CurrentUser()` and delegates to `AssistantService`.

```ts
send(
  @CurrentUser() user: UserResponseDto,
  @Param() params: ConversationIdParamDto,
  @Body() dto: SendMessageDto,
  @Headers('idempotency-key') key: string,
): Promise<SendMessageResponseDto> {
  return this.assistant.sendMessage(user.id, params.id, dto, key);
}
```

Source [assistant.controller.ts](../src/assistant/assistant.controller.ts).

The first action in `AssistantService.sendMessage()` is to claim the turn.

```ts
const result = await this.turns.claimTurn(userId, conversationId, dto, key);
if (result.state === 'completed') {
  return this.response(
    await this.turns.getTurnHistory(userId, conversationId, result.turnId),
  );
}
let claim = result.claim;
```

The turn service verifies conversation ownership, locks the owned conversation row, and checks the request key and content hash. A fresh request creates a USER message with a new turn UUID and PROCESSING status. A completed retry returns the stored response immediately. A conflicting request key or active turn produces HTTP 409. A latest failed or expired turn may be recovered using its original key. [conversation-turns.service.ts](../src/conversations/turns/conversation-turns.service.ts)

## 5. Bind the tool registry to DeepSeek

The assistant builds the registry using the authenticated user ID and claimed turn ID. After resolving any pending executions in a resumed turn, it extracts the LangChain bindings:

```ts
const registry = this.tools.forTurn(userId, claim.turnId);

// After recovering pending tool executions:
const session = this.models.bindTools(
  [...registry.values()].map((entry) => entry.binding),
);
```

Source [assistant.service.ts](../src/assistant/assistant.service.ts).

The model adapter obtains the API key and configured model through NestJS `ConfigService`. It creates `ChatDeepSeek`:

```ts
const llm = new ChatDeepSeek({
  apiKey,
  model: this.config.get('DEEPSEEK_MODEL', { infer: true }),
  temperature: 0,
  maxTokens: 4096,
  timeout: 90000,
  maxRetries: 1,
  modelKwargs: { thinking: { type: 'disabled' } },
});
```

It then creates two bound model runnables:

```ts
const withTools = llm.bindTools(tools);
const finalOnly = llm.bindTools(tools, { tool_choice: 'none' });
```

`withTools` gives the model the registered function signatures and descriptions, allowing it to request tools or return text. `finalOnly` disables tool selection after the configured batch limit. The session selects the appropriate runnable:

```ts
return await (allowTools ? withTools : finalOnly).invoke(messages);
```

Source [assistant-model.service.ts](../src/assistant/model/assistant-model.service.ts).

Binding makes tool definitions available to the model. Actual execution occurs in `AssistantService.executeOne()`. Non-thinking mode allows the standard assistant/tool message sequence to be reconstructed from PostgreSQL when the application restarts.

## 6. Construct LangChain messages and invoke the model

The project uses four LangChain message classes.

| Message class | Purpose |
| --- | --- |
| `SystemMessage` | Current time and instructions about tools, source dates and authorized actions. |
| `HumanMessage` | A message sent by the traveler. |
| `AIMessage` | A reply from the model that may include structured tool calls. |
| `ToolMessage` | The result of a specific requested tool. |

Before every invocation, the assistant reloads the authenticated conversation's completed turns and current processing turn.

```ts
claim = await this.turns.renewTurn(claim);
const modelHistory = await this.turns.getModelHistory(
  userId,
  conversationId,
  claim.turnId,
);
const allowTools = batches < maxBatches;
const answer = await session.invoke(
  [
    new SystemMessage(assistantInstructions()),
    ...reconstructMessages(modelHistory),
  ],
  allowTools,
);
```

Source [assistant.service.ts](../src/assistant/assistant.service.ts).

For the first message in a new conversation, the list conceptually contains:

```ts
[
  new SystemMessage(assistantInstructions()),
  new HumanMessage('What is the latest USD to JPY reference exchange rate?'),
]
```

The system instructions tell DeepSeek to use tools for live and private data, clarify ambiguity, disclose the dates of reference rates and require express permission for writes. The history helper converts the stored record roles to the appropriate LangChain message classes. [assistant-prompt.ts](../src/assistant/model/assistant-prompt.ts) · [assistant-messages.ts](../src/assistant/messages/assistant-messages.ts)

## 7. Interpret AIMessage.tool_calls

DeepSeek might return the following illustrative LangChain message for the currency question:

```ts
new AIMessage({
  content: '',
  tool_calls: [
    {
      id: 'call-fx-1',
      name: 'get_exchange_rate',
      args: { base: 'USD', quote: 'JPY' },
      type: 'tool_call',
    },
  ],
});
```

The model-generated call ID identifies the tool result. It is different from the database turn UUID and client idempotency key.

`AssistantService` checks for malformed LangChain calls and parses the structured call list:

```ts
if (answer.invalid_tool_calls?.length)
  throw new BadGatewayException(
    'Assistant returned malformed tool calls',
  );
const calls = parseCalls(answer.tool_calls ?? []);
```

`parseCalls()` validates the call metadata with Zod and requires distinct call IDs per batch. The orchestrator prepares the calls, persists the batch and executes it:

```ts
records = await history();
const prepared = this.prepareCalls(calls, registry, records, intent);
const batch = await this.turns.appendToolCalls(
  claim,
  answer.text || null,
  prepared,
);
await this.executeBatch(claim, batch, registry, intent);
batches++;
```

Preparation redacts sensitive arguments, associates registered provider information and derives keys for authorized writes. `appendToolCalls()` creates an ASSISTANT record and associated PENDING ToolExecution rows together in PostgreSQL. [assistant.service.ts](../src/assistant/assistant.service.ts) · [assistant-messages.ts](../src/assistant/messages/assistant-messages.ts) · [conversation-turns.service.ts](../src/conversations/turns/conversation-turns.service.ts)

## 8. Execute the requested function

The registry map connects a requested tool name to its function. `executeOne()` first starts the trace, checks the registered tool and validates its arguments. These are excerpts from its validation and invocation branches:

```ts
if (!entry)
  result = failure(
    'UNKNOWN_TOOL',
    'The requested tool is not registered.',
  );
else if (!entry.validate(call.args))
  result = failure(
    'INVALID_ARGUMENTS',
    'The tool arguments do not match its schema.',
  );
```

After the write authorization checks, the authorized tool is invoked with the prepared arguments:

```ts
result = await entry.invoke(call.args);
```

The full method catches domain and provider exceptions, maps them to a safe result, and persists it. [assistant.service.ts](../src/assistant/assistant.service.ts)

For the exchange example, the function chain is:

```text
AssistantService.executeOne()
  -> RegisteredTool.invoke({ base: 'USD', quote: 'JPY' })
  -> LangChain binding.invoke(...)
  -> ExchangeRatesService.getRate(...)
  -> PublicApiHttpService.get(...)
  -> Frankfurter HTTPS API
```

Inside the domain service, the actual request is:

```ts
const response = await this.publicApi.get(
  'exchangeRates',
  `/v1/${date ?? 'latest'}`,
  { base, symbols: quote },
  `Frankfurter has no reference rate for ${base} to ${quote} on the requested date`,
);
```

The shared HTTP service constructs the URL from the provider's allowlisted origin, path and encoded query parameters. The exchange-rate service validates the upstream response and returns the currency pair, decimal rate string, effective date and source metadata:

```ts
return {
  base,
  quote,
  rate: String(rate),
  requestedDate: date ?? null,
  effectiveDate: result.date,
  source: response.source,
};
```

Sources [exchange-rates.service.ts](../src/exchange-rates/exchange-rates.service.ts) · [public-api-http.service.ts](../src/public-api/public-api-http.service.ts).

The `register()` callback wraps that data in the common result envelope. A successful result using the data and retrieval timestamp observed during the Stage 8 live demo looks like this:

```json
{
  "ok": true,
  "data": {
    "base": "USD",
    "quote": "JPY",
    "rate": "161.5",
    "requestedDate": null,
    "effectiveDate": "2026-12-18",
    "source": {
      "provider": "Frankfurter",
      "url": "https://api.frankfurter.dev/v1/latest?base=USD&symbols=JPY",
      "retrievedAt": "2026-12-20T01:22:24.249Z"
    }
  },
  "sources": [
    {
      "provider": "Frankfurter",
      "url": "https://api.frankfurter.dev/v1/latest?base=USD&symbols=JPY",
      "retrievedAt": "2026-12-20T01:22:24.249Z"
    }
  ]
}
```

`effectiveDate` is the date for which the rate applies. `retrievedAt` is when the service obtained the data. The example is a December 20, 2026 verification snapshot. See the [Stage 8 demo](stage-8-demo.md).

## 9. Persist the result and reconstruct a matching ToolMessage

After the function returns, `finishToolExecution()` stores the sanitized result as a TOOL message. Within the same database transaction it updates the execution trace to SUCCEEDED or FAILED, records the result summary and provider, and calculates its duration.

During the next iteration, the history helper rebuilds the assistant message:

```ts
messages.push(
  new AIMessage({
    content: record.content ?? '',
    tool_calls: calls.map((call) => ({ ...call, type: 'tool_call' })),
  }),
);
```

The helper collects the following TOOL records in a map keyed by their call IDs. It requires exactly one result for every call and then appends ToolMessages in the original model call order:

```ts
for (const call of calls) {
  messages.push(
    new ToolMessage({
      tool_call_id: call.id,
      name: call.name,
      content: results.get(call.id)!,
    }),
  );
}
```

Source [assistant-messages.ts](../src/assistant/messages/assistant-messages.ts).

For the currency example the next invocation receives this logical message sequence:

```text
SystemMessage: Current time and assistant instructions
HumanMessage: What is the latest USD to JPY reference exchange rate?
AIMessage: tool_calls = [{ id: "call-fx-1", name: "get_exchange_rate", ... }]
ToolMessage: tool_call_id = "call-fx-1", content = serialized result JSON
```

The same `call-fx-1` links the response to the original call. Parallel reads can finish out of order in the database. Reconstruction matches their IDs and restores the original call order for the model.

### What is stored in PostgreSQL?

A simple completed turn with one tool call produces four ordered messages in a fresh conversation:

| Sequence | Message.role | Content or tool metadata |
| --- | --- | --- |
| 1 | USER | Original message, request key and turn status |
| 2 | ASSISTANT | Optional assistant text and `toolCalls` array |
| 3 | TOOL | Serialized normalized result and `toolCallId` |
| 4 | ASSISTANT | Final natural-language reply |

All rows share a turn UUID. A separate ToolExecution row links to message 2 and tracks the tool ID, name, arguments, provider, status and timing. A batch can contain several such traces and TOOL messages. [Prisma schema](../prisma/schema.prisma) · [conversation-turns.service.ts](../src/conversations/turns/conversation-turns.service.ts)

## 10. Invoke DeepSeek again and complete the turn

DeepSeek now has the requested reference rate and can generate an answer. It may also request additional tools if it needs more information. The orchestrator continues the loop until the model returns text with no tool calls:

```ts
if (!calls.length) {
  if (!answer.text.trim())
    throw new BadGatewayException('Assistant returned an empty answer');
  await this.turns.completeTurn(claim, answer.text);
  return this.response(await history());
}
```

Source [assistant.service.ts](../src/assistant/assistant.service.ts).

The assistant persists the final text and marks the turn COMPLETED in one database transaction. The model and tool invocations occur outside the database transactions.

An illustrative HTTP 201 response from this exchange looks like this:

```json
{
  "conversationId": "8a05e466-e695-4ca6-afb2-48c47e045fdb",
  "turnId": "48d0289f-2f88-47f8-930d-d69e04727c1a",
  "userMessageId": "7a05e466-e695-4ca6-afb2-48c47e045fdb",
  "assistantMessageId": "12db95f7-1b36-4bc1-aeab-a07931d33fd1",
  "reply": "According to Frankfurter, 1 USD = 161.5 JPY, effective December 18, 2026.",
  "sources": [
    {
      "provider": "Frankfurter",
      "url": "https://api.frankfurter.dev/v1/latest?base=USD&symbols=JPY",
      "retrievedAt": "2026-12-20T01:22:24.249Z"
    }
  ],
  "toolTrace": [
    {
      "id": "f164d5a3-03ea-4a1b-a630-ace5a1e4cd71",
      "toolCallId": "call-fx-1",
      "toolName": "get_exchange_rate",
      "provider": "Frankfurter",
      "status": "SUCCEEDED",
      "durationMs": 428,
      "errorCode": null
    }
  ]
}
```

The example contains representative UUIDs and duration. The application derives `sources` from successful stored tool results in this turn, and maps execution traces into safe response DTOs. [send-message-response.dto.ts](../src/conversations/dto/send-message-response.dto.ts) · [conversation-records.ts](../src/conversations/history/conversation-records.ts)

## 11. Understand multiple and dependent tool calls

Suppose the traveler asks to find Tokyo, check tomorrow's forecast and obtain the USD/JPY reference rate. A possible execution sequence is:

1. The first model invocation requests `search_destinations` with `{ query: 'Tokyo' }` and `get_exchange_rate` with `{ base: 'USD', quote: 'JPY' }`.
2. These independent reads execute concurrently. The geocoding result includes coordinates and timezone, while the exchange result supplies the rate and effective date.
3. The next model invocation receives both matching ToolMessages. DeepSeek can now request `get_weather_forecast` for the resolved Japanese city and date.
4. NestJS executes the weather tool. DeepSeek receives its result and combines the location, forecast and exchange rate in the final answer.

The following are valid weather arguments, using the resolved Tokyo coordinates from the Stage 8 demo:

```json
{
  "latitude": 35.6895,
  "longitude": 139.69171,
  "startDate": "2026-12-21",
  "endDate": "2026-12-21"
}
```

Within a single batch, `executeBatch()` groups consecutive reads and runs writes sequentially. It flushes earlier reads before each write:

```ts
for (const call of pending) {
  const entry = registry.get(call.name);
  if (entry?.write) {
    await flushReads();
    await this.executeOne(claim, batch.id, call, entry, intent);
  } else {
    reads.push(this.executeOne(claim, batch.id, call, entry, intent));
  }
}
await flushReads();
```

The `flushReads()` helper waits for all read promises using `Promise.allSettled()`. A normal tool-level failure becomes a persisted error result, so other available results can still be used by the model. A rejected infrastructure operation propagates after the other reads settle. [assistant.service.ts](../src/assistant/assistant.service.ts)

## 12. Use a PostgreSQL read tool

For a question about the traveler's saved trips, DeepSeek can call `list_trips` to obtain a trip UUID, then request `get_trip`. Here is the registered function:

```ts
register(
  'get_trip',
  'Read details of an owned trip by ID.',
  schemas.getTripSchema,
  async ({ tripId }) => ({
    data: await this.trips.getTrip(userId, tripId),
  }),
),
```

The tool's callback closes over the authenticated `userId` from `forTurn(userId, turnId)`. The model supplies only the trip ID. The same domain service used by the REST API `GET /trips/:id` enforces ownership:

```ts
const trip = await this.prisma.trip.findFirst({
  where: { id: tripId, userId },
  select: tripSelect,
});
if (!trip) throw new NotFoundException('Trip was not found');
return trip;
```

Sources [assistant-tools.service.ts](../src/assistant/tools/assistant-tools.service.ts) · [trips.service.ts](../src/trips/trips.service.ts).

## 13. Use an authorized PostgreSQL write tool

Consider this historical example from the demo, assuming the traveler has a USD-budget Tokyo trip:

> Record an expense of 12000 JPY for dinner on 2026-12-19 in my Tokyo trip, then show my remaining budget.

DeepSeek may first read the trip to obtain its UUID, then request `record_expense`. The backend checks explicit intent from the stored latest user message using `explicitWriteIntent()` before invoking the write. For this example the intended allowances are `{ create_trip: 0, record_expense: 1 }`.

During preparation the assistant checks the tool schema and allowance, derives the operation key, and counts distinct operations of that type already used or requested in the turn. Execution checks the allowance and persisted operation key again.

The key function for expense writes is:

```ts
const expenseKey = (args: z.infer<typeof schemas.recordExpenseSchema>) =>
  'ai-' +
  requestHash({
    turnId,
    tool: 'record_expense',
    tripId: args.tripId,
    ...normalizeExpenseInput(args).normalized,
  });
```

The key is based on the turn, tool name, trip ID and normalized business values; `requestHash()` computes a SHA-256 hash. Equivalent writes within the turn can therefore reuse the same durable key even when their model call IDs differ. The authorization gate uses conservative English command detection, so indirect or ambiguous write requests may require clearer wording. [assistant-tools.service.ts](../src/assistant/tools/assistant-tools.service.ts) · [write-intent.ts](../src/assistant/tools/write-intent.ts) · [idempotency.ts](../src/common/idempotency.ts)

The actual registered callback passes the authenticated owner and operation key to the shared expense service:

```ts
async ({ tripId, ...args }) => {
  const result = await this.expenses.createExpenseWithSource(
    userId,
    tripId,
    args,
    expenseKey({ tripId, ...args }),
  );
  return {
    data: result.expense,
    sources: result.source ? [result.source] : [],
  };
},
```

`ExpensesService.createExpenseWithSource()` verifies ownership and date, checks for an existing expense with the same operation key, obtains the historical reference rate when currencies differ, and calculates the amount before insertion. In the event of a unique-constraint race, it searches for the winning record and verifies its request hash.

The conversion and insert use decimal arithmetic and persist the exact details required for later budget calculations:

```ts
const conversion = convertMoney(amount, referenceRate, convertedCurrency);
const created = await this.prisma.expense.create({
  data: {
    ...normalized,
    expenseDate,
    trip: { connect: { id: tripId, userId } },
    convertedAmount: conversion.amount,
    convertedCurrency,
    fxRate: conversion.rate,
    fxRateDate,
    idempotencyKey: key,
    requestHash: hash,
  },
  select: expenseSelect,
});
```

If historical FX is unavailable, the exception occurs before the expense insert. If an expense was successfully written before a turn was interrupted, its durable key allows recovery of the stored expense, effective rate date and converted amount. Its original source retrieval timestamp may be unavailable on recovery. [expenses.service.ts](../src/expenses/expenses.service.ts)

The model can then request `get_trip_summary`. The domain service aggregates stored converted amounts and subtracts the total from the original budget. The following values were observed in the live demo:

| Field | Value |
| --- | --- |
| Budget | 1,500.00 USD |
| Original expense | 12,000 JPY |
| Expense date | 2026-12-19 |
| Effective reference rate date | 2026-12-18 |
| Reference rate | 0.0061919 USD per JPY |
| Converted expense | 74.30 USD |
| Remaining budget | 1,425.70 USD |

See the [Stage 8 demo](stage-8-demo.md) for the verified journey and replay.

## 14. Handle tool errors, limits and retries

The result schema accepts two shapes, a successful value with sources or a safe failure with a code and message:

```ts
export const toolResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.json(),
    sources: z.array(toolSourceSchema),
  }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);
```

Source [assistant-tools.schemas.ts](../src/assistant/tools/assistant-tools.schemas.ts).

For example, an unavailable public provider can produce this TOOL result:

```json
{
  "ok": false,
  "error": {
    "code": "PROVIDER_UNAVAILABLE",
    "message": "The data provider is temporarily unavailable."
  }
}
```

DeepSeek receives the correlated failure result and can explain the missing data while using any other successful results.

| Failure or boundary | Handling |
| --- | --- |
| Unknown tool name | Structured `UNKNOWN_TOOL` result |
| Wrong tool arguments | Structured `INVALID_ARGUMENTS` result |
| Unauthorized write | Structured `WRITE_NOT_AUTHORIZED` result |
| Unowned trip | Safe `NOT_FOUND` tool result |
| Upstream provider unavailable | Structured `PROVIDER_UNAVAILABLE` result |
| Malformed call metadata or duplicate IDs | HTTP 502; failed turn |
| DeepSeek unavailable | HTTP 503 from the adapter |
| Iteration limit reached | Final-only invocation; HTTP 502 if further calls are returned |

`TOOL_MAX_ITERATIONS` bounds the number of tool-call batches per turn (default 8, allowed range 1–20), and `MAX_CALLS_PER_BATCH` is 10. A final-only invocation is available after the configured number of batches. Public-provider HTTP timeouts and retries are controlled separately by `HTTP_TIMEOUT_MS` and `HTTP_MAX_RETRIES`.

A completed client retry bypasses model invocation and returns the original answer. A latest failed or expired turn can resume pending stored executions and reconstruct the conversation. The turn lease and version checks prevent a superseded worker from committing results under an old claim. [environment.ts](../src/config/environment.ts) · [public-api-http.service.ts](../src/public-api/public-api-http.service.ts) · [conversation-turns.service.ts](../src/conversations/turns/conversation-turns.service.ts)

## 15. Try the flow in Swagger and read the tests

Follow the [local development guide](local-development.md), start NestJS and open [Swagger UI](http://localhost:3000/docs). Register, log in, authorize the bearer token and create a conversation. Send these prompts separately using a new idempotency key for each new turn:

| User prompt | What to inspect |
| --- | --- |
| What is the latest USD to JPY reference exchange rate? | FX tool, Frankfurter source and effective date |
| Find Tokyo, Japan and check tomorrow's weather. | Geocoding followed by the forecast tool |
| List my trips. | Owner-scoped PostgreSQL read |
| Create a Tokyo trip with a budget of 1500 USD, from the specified start date to end date. | Supply actual dates and inspect the authorized write |
| Record an expense of 12000 JPY on my Tokyo trip for a past date and show my remaining budget. | Historical exchange-rate conversion, expense write and trip summary |

Inspect the message response's `reply`, `sources` and `toolTrace`. Retrieve `GET /conversations/{id}/messages` for ordered history and safe trace summaries. Use `GET /trips/{id}/expenses` or `GET /trips/{id}/summary` to independently check the stored database values. Public history exposes summarized executions; sanitized tool content remains available through the internal replay path.

For the complete repeatable live workflow, see the [Swagger demo guide](stage-8-demo.md). With the dedicated test database migrated and a DeepSeek key configured, the demo script can be run with:

```powershell
npm run build
node scripts/live-demo.cjs
```

The deterministic tests are especially useful for learning how the protocol works. For example, the assistant E2E test scripts a model response with multiple calls, then checks the exact reconstructed tool-message IDs before the mock model gives its final reply:

```ts
expect(
  messages
    .filter((message) => ToolMessage.isInstance(message))
    .map((message) => message.tool_call_id),
).toEqual(['geo', 'list', 'invalid', 'unknown']);
```

Source [assistant.e2e-spec.ts](../test/assistant.e2e-spec.ts).

Further test examples:

- [assistant.service.spec.ts](../src/assistant/assistant.service.spec.ts) covers no-tool answers, malformed calls and completed replay.
- [assistant-tools.service.spec.ts](../src/assistant/tools/assistant-tools.service.spec.ts) covers registration, strict argument schemas and stable write keys.
- [assistant-messages.spec.ts](../src/assistant/messages/assistant-messages.spec.ts) covers parallel completion order and invalid result correlations.
- [assistant.e2e-spec.ts](../test/assistant.e2e-spec.ts) covers persisted tool calls, errors, authorization, retry and iteration limits.
