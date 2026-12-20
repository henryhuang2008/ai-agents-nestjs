# Stage 2 — Prisma schema and migration proposal

**Status:** Approved and implemented on 2026-12-19. This document defines the initial PostgreSQL schema for the existing Travel Companion MVP and records the confirmation required by [AGENTS.md](../AGENTS.md).

## Database conventions

- PostgreSQL 17, Prisma 7.10.1 and the Prisma PostgreSQL adapter (`@prisma/adapter-pg`) with the `pg` driver.
- Six entities: `User`, `Trip`, `Expense`, `Conversation`, `Message` and `ToolExecution`.
- Primary keys are UUIDs with PostgreSQL `gen_random_uuid()` defaults.
- Creation timestamps default to `now()` and mutable records have Prisma-managed `updatedAt`. Timestamp columns use `timestamptz(3)`.
- Trip and expense calendar dates use PostgreSQL `date`, exposed as Prisma `DateTime @db.Date`. Services will interpret trip status in the destination timezone and exchange-rate dates as reference-provider calendar dates.
- Prisma model and field names use the application's existing domain terminology; table and constraint names are established by the initial migration.

## Entity definitions

Required fields are listed without `?`. Nullable fields carry `?`.

### User

| Field | Proposed type / constraint |
|---|---|
| `id` | UUID, primary key |
| `email` | `String @db.VarChar(254)`, unique, trimmed lowercase |
| `passwordHash` | `String @db.VarChar(255)` |
| `role` | `Role` enum, default `USER` |
| `createdAt`, `updatedAt` | Timestamp |

`Role` values are `USER` and `ADMIN`. Administrative functionality will be defined in its own future scope. Authentication services will normalize emails and hash passwords before writing the user record.

### Trip

| Field | Proposed type / constraint |
|---|---|
| `id` | UUID, primary key |
| `userId` | UUID FK to `User.id` |
| `name` | `String @db.VarChar(120)` |
| `city` | `String @db.VarChar(160)` |
| `countryCode` | `String @db.Char(2)` |
| `latitude`, `longitude` | `Decimal @db.Decimal(9,6)` |
| `timezone` | `String @db.VarChar(64)`; IANA timezone |
| `startDate`, `endDate` | `DateTime @db.Date` |
| `budgetAmount` | `Decimal @db.Decimal(19,4)` |
| `budgetCurrency` | `String @db.Char(3)` |
| `idempotencyKey` | `String @db.VarChar(128)` |
| `requestHash` | `String @db.Char(64)`; SHA-256 of normalized request |
| `createdAt`, `updatedAt` | Timestamp |

Unique `(userId, idempotencyKey)`. Index `(userId, startDate, endDate)` supports owned trip queries. Trip status is calculated as `UPCOMING`, `ACTIVE` or `COMPLETED` based on the current local date in the saved timezone, so it stays current without scheduled updates.

### Expense

| Field | Proposed type / constraint |
|---|---|
| `id` | UUID, primary key |
| `tripId` | UUID FK to `Trip.id` |
| `category` | `ExpenseCategory` enum |
| `description` | `String @db.VarChar(500)` |
| `amount` | `Decimal @db.Decimal(19,4)`; original amount |
| `currency` | `String @db.Char(3)`; original currency |
| `expenseDate` | `DateTime @db.Date` |
| `convertedAmount` | `Decimal @db.Decimal(19,4)`; amount in the trip budget currency |
| `convertedCurrency` | `String @db.Char(3)`; currency at time of booking |
| `fxRate` | `Decimal @db.Decimal(24,12)`; quote per unit of original currency |
| `fxRateDate` | `DateTime @db.Date`; effective provider rate date |
| `idempotencyKey` | `String @db.VarChar(128)` |
| `requestHash` | `String @db.Char(64)` |
| `createdAt`, `updatedAt` | Timestamp |

`ExpenseCategory` values are `FOOD`, `TRANSPORT`, `ACCOMMODATION`, `ACTIVITIES`, `SHOPPING` and `OTHER`. Unique `(tripId, idempotencyKey)`. Indexes `(tripId, expenseDate)` and `(tripId, category, expenseDate)` support history and category/date totals.

### Conversation

| Field | Proposed type / constraint |
|---|---|
| `id` | UUID, primary key |
| `userId` | UUID FK to `User.id` |
| `nextSequence` | `Int`, default `1`; allocates ordered messages transactionally |
| `createdAt`, `updatedAt` | Timestamp |

Index `(userId, updatedAt)` supports retrieval of owned conversations. In Stage 6, allocating message sequences and inserting records will use a transaction. Turn processing will use a transactional claim to prevent simultaneous executions of the same conversation turn.

### Message

| Field | Proposed type / constraint |
|---|---|
| `id` | UUID, primary key |
| `conversationId` | UUID FK to `Conversation.id` |
| `sequence` | `Int`, positive |
| `turnId` | UUID; shared by messages from the same user turn |
| `role` | `MessageRole` enum (`USER`, `ASSISTANT`, `TOOL`) |
| `content` | `String? @db.Text`; nullable for tool-only assistant responses |
| `toolCalls` | `Json?`; structured assistant call names, IDs and arguments |
| `toolCallId` | `String? @db.VarChar(128)`; correlation on the tool result message |
| `requestKey`, `requestHash` | `String? @db.VarChar(128)`, `String? @db.Char(64)`; user-turn idempotency |
| `turnStatus` | `TurnStatus?` (`PROCESSING`, `COMPLETED`, `FAILED`); set on user-turn records |
| `createdAt`, `updatedAt` | Timestamp |

Unique `(conversationId, sequence)` and `(conversationId, requestKey)`. PostgreSQL permits multiple null request keys, allowing assistant and tool messages in the same turn. Index `(conversationId, turnId, sequence)` groups a turn's messages for replay or recovery. LangChain can reconstruct the chronological user messages, AI messages and correlated tool messages from these fields. Stage 7 will supply provider-specific protocol metadata if required for the active tool exchange and persist only data needed for legitimate replay.

### ToolExecution

| Field | Proposed type / constraint |
|---|---|
| `id` | UUID, primary key |
| `messageId` | UUID FK to the assistant `Message.id` |
| `toolCallId` | `String @db.VarChar(128)` |
| `toolName` | `String @db.VarChar(100)` |
| `provider` | `String? @db.VarChar(100)` |
| `arguments` | `Json`; validated and sanitized arguments |
| `resultSummary` | `Json?`; sanitized execution result summary |
| `operationKey` | `String? @db.VarChar(128)`; stable write-operation identity when applicable |
| `status` | `ToolExecutionStatus` (`PENDING`, `RUNNING`, `SUCCEEDED`, `FAILED`), default `PENDING` |
| `errorCode` | `String? @db.VarChar(100)` |
| `startedAt`, `completedAt` | Nullable timestamps |
| `durationMs` | `Int?`; nonnegative |
| `createdAt`, `updatedAt` | Timestamp |

Unique `(messageId, toolCallId)` prevents duplicate trace rows for a single assistant call. The domain records' scoped idempotency constraints govern write deduplication. Index `(messageId, createdAt)` supports ordered trace retrieval.

## Relationships and deletion

```mermaid
erDiagram
  USER ||--o{ TRIP : owns
  TRIP ||--o{ EXPENSE : has
  USER ||--o{ CONVERSATION : owns
  CONVERSATION ||--o{ MESSAGE : has
  MESSAGE ||--o{ TOOL_EXECUTION : triggers
```

| Foreign key | Delete behavior |
|---|---|
| `Trip.userId`, `Conversation.userId` | `Restrict` — account deletion requires explicit handling of owned resources. |
| `Expense.tripId` | `Restrict` — existing spending records must be handled before a trip is deleted. |
| `Message.conversationId` | `Cascade` — conversation history is owned by its conversation. |
| `ToolExecution.messageId` | `Cascade` — tool traces belong to their assistant message. |

All foreign keys use `onUpdate: Cascade`. Ownership is enforced by scoped Prisma queries in the future domain and assistant services.

## Financial and integrity rules

- `budgetAmount` and `amount` are positive. Converted amounts may round to zero for tiny expenses. `fxRate` is positive and `fxRateDate` is no later than `expenseDate`.
- ISO 4217 currency codes are stored as uppercase three-letter strings. APIs validate supported currencies and their minor units. Use decimal strings at the REST boundary, full decimal arithmetic internally and half-up rounding to the budget currency's minor-unit precision at booking. Same-currency conversion uses rate 1 and the expense date.
- The trip's budget currency is fixed during the MVP. Expenses retain original and converted currencies, settled amounts and the effective exchange-rate date. The spending summary uses stored converted amounts.
- Database check constraints cover normalized lowercase emails, date ordering, coordinate ranges, positive/nonnegative amounts, uppercase code formats, positive message sequences and nonnegative durations. The initial SQL migration includes these checks because Prisma does not express all PostgreSQL check constraints directly.
- Scoped idempotency keys and normalized input SHA-256 hashes distinguish exact retries from conflicting reuse. The domain service will compare hashes and return the existing record or HTTP 409. This remains consistent with the REST contracts in the project plan.

## Implementation and migration sequence

1. Install `prisma` 7.10.1, `@prisma/client` 7.10.1, `@prisma/adapter-pg` 7.10.1, `pg` and its TypeScript types.
2. After approval, create `prisma/schema.prisma` with PostgreSQL datasource and the `prisma-client` generator configured for the existing NestJS CommonJS build. Generate the client under the application source tree and keep generated files out of source control and formatting/lint checks.
3. Add `prisma.config.ts` loading the existing `DATABASE_URL` from local environment configuration. Use `npx prisma migrate dev --create-only --name init` to generate the initial migration for inspection. Add the approved database check constraints to the unapplied SQL.
4. Check the target development database, apply the initial migration without resetting existing data, then run `npx prisma generate` and inspect migration status, tables, foreign keys and unique constraints.
5. Add global `PrismaModule`, injectable `PrismaService` using `PrismaPg` and NestJS lifecycle hooks, and a global exception filter returning safe `409`, `404` and `400` responses for P2002, P2025 and P2003.
6. Verify a create/read/rollback transaction against local PostgreSQL, add demonstration seed instructions, and mock Prisma in automated tests that must remain independent of the database.
7. Run `npx prisma generate`, `npm run build`, `npm run lint`, `npm run test` and `npm run test:e2e` in repository order. Verify the scaffold still starts with PostgreSQL.

Approval of this proposal authorizes creation of the schema and initial development migration. It leaves the subsequent authentication guard design for the separate Stage 3 confirmation.

## Implementation result

- [Prisma schema](../prisma/schema.prisma) and [initial migration](../prisma/migrations/20261219141616_init/migration.sql) are implemented. The migration was generated with `--create-only`, reviewed, then applied using `prisma migrate deploy`. Migration status reports that the local database is current.
- All six models exist with five foreign keys and 18 check constraints. A rolled-back Prisma integration transaction verified storage, retrieval, decimal conversion values and message/tool-call relationships. Separate negative checks rejected a duplicate operation key and a negative trip budget.
- Prisma Client 7.10.1 generated and the NestJS application starts with the configured adapter. Build, lint, 11 unit tests and two E2E tests pass. The optional demo seed SQL in the [local development instructions](local-development.md) was successfully tested with a rollback.
