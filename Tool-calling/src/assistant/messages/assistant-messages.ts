import {
  AIMessage,
  BaseMessage,
  HumanMessage,
  ToolMessage,
} from '@langchain/core/messages';
import { BadGatewayException } from '@nestjs/common';
import { ConversationMessageRecord } from '../../conversations/history/conversation-records';
import { MessageRole } from '../../generated/prisma/client';
import {
  ModelToolCall,
  storedToolCallsSchema,
} from '../tools/assistant-tools.schemas';

export function parseCalls(input: unknown): ModelToolCall[] {
  const parsed = storedToolCallsSchema.safeParse(input);
  if (
    !parsed.success ||
    new Set(parsed.data.map((call) => call.id)).size !== parsed.data.length
  ) {
    throw new BadGatewayException('Assistant returned malformed tool calls');
  }
  return parsed.data;
}

export function reconstructMessages(
  records: ConversationMessageRecord[],
): BaseMessage[] {
  const messages: BaseMessage[] = [];
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    if (record.role === MessageRole.USER) {
      messages.push(new HumanMessage(record.content ?? ''));
    } else if (record.role === MessageRole.ASSISTANT) {
      const calls = parseCalls(record.toolCalls ?? []);
      messages.push(
        new AIMessage({
          content: record.content ?? '',
          tool_calls: calls.map((call) => ({ ...call, type: 'tool_call' })),
        }),
      );
      if (!calls.length) continue;
      const results = new Map<string, string>();
      while (records[index + 1]?.role === MessageRole.TOOL) {
        const result = records[++index];
        if (
          !result.toolCallId ||
          result.content === null ||
          results.has(result.toolCallId)
        ) {
          throw new BadGatewayException('Stored tool results are inconsistent');
        }
        results.set(result.toolCallId, result.content);
      }
      if (
        calls.length !== results.size ||
        calls.some((call) => !results.has(call.id))
      ) {
        throw new BadGatewayException('Stored tool results are incomplete');
      }
      for (const call of calls) {
        messages.push(
          new ToolMessage({
            tool_call_id: call.id,
            name: call.name,
            content: results.get(call.id)!,
          }),
        );
      }
    } else {
      throw new BadGatewayException('Unexpected stored tool result');
    }
  }
  return messages;
}
