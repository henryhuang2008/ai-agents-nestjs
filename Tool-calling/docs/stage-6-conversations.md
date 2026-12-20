# Stage 6 — Conversations and execution history

**Status:** Complete. Build, lint, 85 unit tests, 20 E2E tests and the compiled-app restart check passed.

Stage 6 implements the conversation and turn storage foundation for the DeepSeek/LangChain assistant. The approved Prisma schema and JWT guard design support the storage and REST endpoints.

## REST endpoints

| Method and route | Input | Successful response |
|---|---|---|
| `POST /conversations` | JWT bearer identity | `201` with conversation UUID, creation and update timestamps |
| `GET /conversations/:id/messages` | Conversation UUID, JWT, optional `cursor` and `limit` | `200` with `{ items, nextCursor }`, in ascending sequence order |
| `POST /conversations/:id/messages` | Conversation UUID, JWT, `Idempotency-Key`, message body | Implemented in Stage 7; see [assistant guide](stage-7-assistant.md) |

The Stage 6 routes are documented in Swagger. A missing or invalid token returns `401`, an invalid UUID or pagination value returns `400`, and a conversation or cursor outside the authenticated owner's scope returns `404`. History defaults to 20 messages per page and supports limits of 1–100.

### Stage 7 message submission contract

The implemented `SendMessageDto` validates a nonempty, trimmed message of at most 10,000 characters. Stage 7 attaches it to `POST /conversations/:id/messages` and orchestrates the assistant response. Example request:

```json
{"content":"What is the weather in Tokyo tomorrow?"}
```

The caller supplies a stable `Idempotency-Key` header. The implemented `SendMessageResponseDto` defines the final `201` response:

- `conversationId`, `turnId`, `userMessageId`, `assistantMessageId`
- `reply` — final assistant answer
- `sources` — provider, request URL and retrieval timestamp for live information
- `toolTrace` — safe execution summaries with the tool call ID, tool name, provider, status and duration

The [Stage 7 assistant guide](stage-7-assistant.md) documents the implemented handler and live DeepSeek results.

## Transactional turn processing

`ConversationTurnsService` uses a PostgreSQL row lock on the owner-scoped `Conversation` record for every turn mutation. It allocates `nextSequence` and writes messages in the same Prisma transaction, so concurrent requests cannot assign duplicate sequence numbers. Model and external tool calls will run outside the database transactions.

| Event | Behavior |
|---|---|
| New key, no active turn | Allocate a UUID turn, persist the user message and mark it `PROCESSING`. |
| Same key, same normalized input, completed | Return the completed turn IDs for replay from stored history. |
| Same key, different normalized input | `409 Conflict`. |
| Another request while a turn is processing | `409 Conflict`; retry the original key when appropriate. |
| Failed latest turn, same key and input | Reclaim the existing turn and continue using persisted state. |
| Expired latest processing turn, same key and input | Reclaim after the 15-minute lease expires. |
| Attempt to resume an earlier failed turn after a later turn exists | `409 Conflict`, keeping turn ordering intact. |

An active claim carries the user message's exact `updatedAt` version. Every mutation checks the user, conversation, turn status and version under the row lock. Reclaiming or renewing a claim sets a new version, so a superseded worker cannot append messages or finish an execution. Stage 7 can renew a lease between tool batches. A running call is finished or recovered before renewal.

The database unique `(conversationId, requestKey)` constraint and normalized SHA-256 request hash enforce durable message-submission idempotency. An expired turn with a different incoming key remains protected; the caller can retry the original key to recover it.

## Persisting model messages and execution traces

The injectable `ConversationTurnsService` exposes the storage operations that the Stage 7 assistant will coordinate:

| Operation | Purpose |
|---|---|
| `claimTurn` | Create, replay or recover an owner-scoped turn. |
| `renewTurn` | Renew the active claim between tool batches. |
| `appendToolCalls` | Persist an assistant message with correlated tool call IDs, names and sanitized arguments, and create its `PENDING` execution rows in one transaction. |
| `startToolExecution` | Transition a pending execution to `RUNNING`. A resumed turn may restart a previously running call with the existing operation key. |
| `finishToolExecution` | Persist the sanitized result summary and TOOL message with its matching call ID atomically. Mark the trace `SUCCEEDED` or `FAILED`, record its duration and optionally a safe error code. Identical completion retries return the stored tool message. |
| `completeTurn` | Persist the final assistant message and transition the user turn to `COMPLETED` atomically, after all of its tool calls are resolved. |
| `failTurn` | Mark the active user turn `FAILED` while preserving its messages and execution state for recovery. |
| `getTurnHistory`, `getModelHistory` | Read the internal owner-scoped message and execution data needed to replay or reconstruct a model conversation. Model history includes completed turns and the specified current processing turn. Earlier failed turns remain visible in public history. |

The model-history path preserves the original message sequence, assistant tool call IDs and sanitized arguments, and TOOL message content. Stage 7 must resolve any persisted pending or previously running calls before asking DeepSeek for the next response. A write tool should retain its stable operation key when resumed, so the Stage 5 domain idempotency constraints protect a write if a previous execution completed externally before its tool result was persisted.

Tool execution errors can be stored as failed tool results for the model to handle. A failed individual tool does not automatically make the whole conversation turn fail.

## Data exposure

The public history response exposes user and assistant text, message roles, sequences, turn status, correlated call IDs/names and summarized tool execution status. Raw tool result content, raw arguments, request hashes and internal operation keys are reserved for the owner-scoped internal replay path. Known credential fields and recognizable Bearer tokens, JWTs, bcrypt hashes and API keys are redacted before tool data is persisted. Provider headers, raw responses and internal metadata are also removed from the trace data. The services do not log message or tool payloads.

## Verification result

- Unit tests verified ownership, sequence allocation, idempotency, claim recovery and safe history projections using mocked Prisma.
- PostgreSQL-backed E2E tests using the dedicated local `travel_companion_test` database exercised concurrent claims, completed replays, failed and expired turn recovery, correlated parallel tool results, repeated tool completions, paginated history and cross-owner rejection.
- A separate compiled-app restart check created a complete turn, closed its NestJS context, reconstructed the four ordered messages and matched tool result in a fresh context, and replayed the completed turn using the original key.
- Swagger verification, build, lint, 85 unit tests and 20 E2E tests passed. All temporary Stage 6 test accounts and their conversations were removed.

