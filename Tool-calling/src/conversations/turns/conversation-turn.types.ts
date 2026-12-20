import { Prisma } from '../../generated/prisma/client';

export interface TurnClaim {
  userId: string;
  conversationId: string;
  turnId: string;
  userMessageId: string;
  version: Date;
}

export type ClaimTurnResult =
  | { state: 'claimed'; claim: TurnClaim; resumed: boolean }
  | { state: 'completed'; turnId: string; userMessageId: string };

export interface PersistedToolCallInput {
  id: string;
  name: string;
  args: Prisma.JsonObject;
  provider?: string;
  operationKey?: string;
}

export interface ToolResultInput {
  result: Prisma.JsonValue;
  summary: Prisma.JsonObject;
  errorCode?: string;
  provider?: string;
}
