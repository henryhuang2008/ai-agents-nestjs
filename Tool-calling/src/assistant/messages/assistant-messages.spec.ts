import { ToolMessage } from '@langchain/core/messages';
import { ConversationMessageRecord } from '../../conversations/history/conversation-records';
import { MessageRole } from '../../generated/prisma/client';
import { reconstructMessages } from './assistant-messages';

function message(
  overrides: Partial<ConversationMessageRecord>,
): ConversationMessageRecord {
  return {
    id: 'record',
    conversationId: 'conversation',
    sequence: 1,
    turnId: 'turn',
    role: MessageRole.ASSISTANT,
    content: '',
    toolCalls: null,
    toolCallId: null,
    turnStatus: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    toolExecutions: [],
    ...overrides,
  };
}

describe('Assistant message correlation', () => {
  const assistant = message({
    toolCalls: [
      { id: 'first', name: 'get_trip', args: {} },
      { id: 'second', name: 'list_trips', args: {} },
    ],
  });
  const first = message({
    role: MessageRole.TOOL,
    toolCallId: 'first',
    content: '{"ok":true}',
  });
  const second = message({
    role: MessageRole.TOOL,
    toolCallId: 'second',
    content: '{"ok":true}',
  });

  it('reconstructs results in model call order even if parallel reads finish out of order', () => {
    const result = reconstructMessages([assistant, second, first]);
    expect(
      result
        .filter((item) => ToolMessage.isInstance(item))
        .map((item) => item.tool_call_id),
    ).toEqual(['first', 'second']);
  });

  it('rejects mismatched and missing call IDs before sending history to the provider', () => {
    const mismatched = { ...second, toolCallId: 'unrelated' };
    expect(() => reconstructMessages([assistant, first, mismatched])).toThrow(
      'Stored tool results are incomplete',
    );
    expect(() => reconstructMessages([assistant, first])).toThrow(
      'Stored tool results are incomplete',
    );
    expect(() => reconstructMessages([assistant, first, first])).toThrow(
      'Stored tool results are inconsistent',
    );
  });
});
