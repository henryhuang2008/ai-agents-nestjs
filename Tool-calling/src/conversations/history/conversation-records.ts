import { MessageRole, Prisma } from '../../generated/prisma/client';
import {
  MessageHistoryResponseDto,
  ToolCallResponseDto,
  ToolExecutionResponseDto,
} from '../dto/message-history-response.dto';
import { redactText } from './conversation-redaction';

export const toolExecutionSelect = {
  id: true,
  messageId: true,
  toolCallId: true,
  toolName: true,
  provider: true,
  arguments: true,
  resultSummary: true,
  operationKey: true,
  status: true,
  errorCode: true,
  startedAt: true,
  completedAt: true,
  durationMs: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ToolExecutionSelect;

export const conversationMessageSelect = {
  id: true,
  conversationId: true,
  sequence: true,
  turnId: true,
  role: true,
  content: true,
  toolCalls: true,
  toolCallId: true,
  turnStatus: true,
  createdAt: true,
  updatedAt: true,
  toolExecutions: {
    orderBy: { createdAt: 'asc' },
    select: toolExecutionSelect,
  },
} satisfies Prisma.MessageSelect;

export type ConversationMessageRecord = Prisma.MessageGetPayload<{
  select: typeof conversationMessageSelect;
}>;
export type ToolExecutionRecord = Prisma.ToolExecutionGetPayload<{
  select: typeof toolExecutionSelect;
}>;

export function toToolTrace(
  record: ToolExecutionRecord,
): ToolExecutionResponseDto {
  return {
    id: record.id,
    toolCallId: redactText(record.toolCallId),
    toolName: redactText(record.toolName),
    provider: record.provider ? redactText(record.provider) : null,
    status: record.status,
    durationMs: record.durationMs,
    errorCode: record.errorCode ? redactText(record.errorCode) : null,
  };
}

function summarizeToolCalls(
  value: Prisma.JsonValue | null,
): ToolCallResponseDto[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((call) => {
    if (
      call &&
      typeof call === 'object' &&
      !Array.isArray(call) &&
      typeof call.id === 'string' &&
      typeof call.name === 'string'
    ) {
      return [{ id: redactText(call.id), name: redactText(call.name) }];
    }
    return [];
  });
}

export function toMessageHistory(
  record: ConversationMessageRecord,
): MessageHistoryResponseDto {
  return {
    id: record.id,
    conversationId: record.conversationId,
    sequence: record.sequence,
    turnId: record.turnId,
    role: record.role,
    // Tool results remain available to the internal replay path. History exposes their trace summary.
    content:
      record.role === MessageRole.TOOL
        ? null
        : record.content === null
          ? null
          : redactText(record.content),
    toolCalls: summarizeToolCalls(record.toolCalls),
    toolCallId: record.toolCallId ? redactText(record.toolCallId) : null,
    turnStatus: record.turnStatus,
    toolExecutions: record.toolExecutions.map(toToolTrace),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
