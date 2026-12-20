-- CreateEnum
CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('FOOD', 'TRANSPORT', 'ACCOMMODATION', 'ACTIVITIES', 'SHOPPING', 'OTHER');

-- CreateEnum
CREATE TYPE "MessageRole" AS ENUM ('USER', 'ASSISTANT', 'TOOL');

-- CreateEnum
CREATE TYPE "TurnStatus" AS ENUM ('PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ToolExecutionStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" VARCHAR(254) NOT NULL,
    "passwordHash" VARCHAR(255) NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'USER',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trip" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "city" VARCHAR(160) NOT NULL,
    "countryCode" CHAR(2) NOT NULL,
    "latitude" DECIMAL(9,6) NOT NULL,
    "longitude" DECIMAL(9,6) NOT NULL,
    "timezone" VARCHAR(64) NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "budgetAmount" DECIMAL(19,4) NOT NULL,
    "budgetCurrency" CHAR(3) NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tripId" UUID NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "expenseDate" DATE NOT NULL,
    "convertedAmount" DECIMAL(19,4) NOT NULL,
    "convertedCurrency" CHAR(3) NOT NULL,
    "fxRate" DECIMAL(24,12) NOT NULL,
    "fxRateDate" DATE NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conversation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "nextSequence" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversationId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "turnId" UUID NOT NULL,
    "role" "MessageRole" NOT NULL,
    "content" TEXT,
    "toolCalls" JSONB,
    "toolCallId" VARCHAR(128),
    "requestKey" VARCHAR(128),
    "requestHash" CHAR(64),
    "turnStatus" "TurnStatus",
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ToolExecution" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "messageId" UUID NOT NULL,
    "toolCallId" VARCHAR(128) NOT NULL,
    "toolName" VARCHAR(100) NOT NULL,
    "provider" VARCHAR(100),
    "arguments" JSONB NOT NULL,
    "resultSummary" JSONB,
    "operationKey" VARCHAR(128),
    "status" "ToolExecutionStatus" NOT NULL DEFAULT 'PENDING',
    "errorCode" VARCHAR(100),
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "durationMs" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ToolExecution_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Trip_userId_startDate_endDate_idx" ON "Trip"("userId", "startDate", "endDate");

-- CreateIndex
CREATE UNIQUE INDEX "Trip_userId_idempotencyKey_key" ON "Trip"("userId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Expense_tripId_expenseDate_idx" ON "Expense"("tripId", "expenseDate");

-- CreateIndex
CREATE INDEX "Expense_tripId_category_expenseDate_idx" ON "Expense"("tripId", "category", "expenseDate");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_tripId_idempotencyKey_key" ON "Expense"("tripId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Conversation_userId_updatedAt_idx" ON "Conversation"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "Message_conversationId_turnId_sequence_idx" ON "Message"("conversationId", "turnId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "Message_conversationId_sequence_key" ON "Message"("conversationId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "Message_conversationId_requestKey_key" ON "Message"("conversationId", "requestKey");

-- CreateIndex
CREATE INDEX "ToolExecution_messageId_createdAt_idx" ON "ToolExecution"("messageId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ToolExecution_messageId_toolCallId_key" ON "ToolExecution"("messageId", "toolCallId");

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolExecution" ADD CONSTRAINT "ToolExecution_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- PostgreSQL integrity checks for invariants not represented directly in Prisma.
ALTER TABLE "User" ADD CONSTRAINT "User_email_normalized_check"
    CHECK ("email" <> '' AND "email" = lower(btrim("email")));

ALTER TABLE "Trip"
    ADD CONSTRAINT "Trip_dates_check" CHECK ("startDate" <= "endDate"),
    ADD CONSTRAINT "Trip_coordinates_check" CHECK ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180),
    ADD CONSTRAINT "Trip_budget_check" CHECK ("budgetAmount" > 0),
    ADD CONSTRAINT "Trip_country_code_check" CHECK ("countryCode" ~ '^[A-Z]{2}$'),
    ADD CONSTRAINT "Trip_budget_currency_check" CHECK ("budgetCurrency" ~ '^[A-Z]{3}$'),
    ADD CONSTRAINT "Trip_request_hash_check" CHECK ("requestHash" ~ '^[0-9a-f]{64}$');

ALTER TABLE "Expense"
    ADD CONSTRAINT "Expense_amount_check" CHECK ("amount" > 0 AND "convertedAmount" >= 0),
    ADD CONSTRAINT "Expense_fx_rate_check" CHECK ("fxRate" > 0 AND "fxRateDate" <= "expenseDate"),
    ADD CONSTRAINT "Expense_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$' AND "convertedCurrency" ~ '^[A-Z]{3}$'),
    ADD CONSTRAINT "Expense_request_hash_check" CHECK ("requestHash" ~ '^[0-9a-f]{64}$');

ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_next_sequence_check"
    CHECK ("nextSequence" > 0);

ALTER TABLE "Message"
    ADD CONSTRAINT "Message_sequence_check" CHECK ("sequence" > 0),
    ADD CONSTRAINT "Message_request_hash_check" CHECK ("requestHash" IS NULL OR "requestHash" ~ '^[0-9a-f]{64}$'),
    ADD CONSTRAINT "Message_request_fields_check" CHECK (("requestKey" IS NULL) = ("requestHash" IS NULL)),
    ADD CONSTRAINT "Message_turn_fields_check" CHECK ("role" = 'USER' OR ("requestKey" IS NULL AND "requestHash" IS NULL AND "turnStatus" IS NULL));

ALTER TABLE "ToolExecution"
    ADD CONSTRAINT "ToolExecution_duration_check" CHECK ("durationMs" IS NULL OR "durationMs" >= 0),
    ADD CONSTRAINT "ToolExecution_dates_check" CHECK ("startedAt" IS NULL OR "completedAt" IS NULL OR "startedAt" <= "completedAt");
