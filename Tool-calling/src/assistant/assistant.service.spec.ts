import { Test } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { AIMessage } from '@langchain/core/messages';
import { ConfigService } from '@nestjs/config';
import { ConversationTurnsService } from '../conversations/turns/conversation-turns.service';
import { MessageRole } from '../generated/prisma/client';
import { AssistantModelService } from './model/assistant-model.service';
import { AssistantService } from './assistant.service';
import { AssistantToolsService } from './tools/assistant-tools.service';
import { explicitWriteIntent } from './tools/write-intent';

describe('AssistantService', () => {
  const claim = {
    userId: 'owner',
    conversationId: 'conversation',
    turnId: 'turn',
    userMessageId: 'user-message',
    version: new Date(),
  };
  const user = {
    id: 'user-message',
    role: MessageRole.USER,
    content: 'Hello',
    toolCalls: null,
    toolExecutions: [],
    conversationId: claim.conversationId,
    turnId: claim.turnId,
  };
  const final = {
    id: 'assistant-message',
    role: MessageRole.ASSISTANT,
    content: 'Hello!',
    toolCalls: null,
    toolExecutions: [],
  };
  const invoke = jest.fn<() => Promise<AIMessage>>();
  const bindTools = jest.fn(() => ({ invoke }));
  const turns = {
    claimTurn: jest.fn<() => Promise<unknown>>(),
    renewTurn: jest.fn(() => Promise.resolve(claim)),
    getTurnHistory: jest.fn<() => Promise<unknown>>(),
    getModelHistory: jest.fn(() => Promise.resolve([user])),
    completeTurn: jest.fn(() => Promise.resolve(final)),
    failTurn: jest.fn(() => Promise.resolve(undefined)),
  };
  let service: AssistantService;

  beforeEach(async () => {
    jest.clearAllMocks();
    turns.claimTurn.mockResolvedValue({
      state: 'claimed',
      claim,
      resumed: false,
    });
    turns.getTurnHistory
      .mockResolvedValueOnce([user])
      .mockResolvedValue([user, final]);
    const module = await Test.createTestingModule({
      providers: [
        AssistantService,
        { provide: ConversationTurnsService, useValue: turns },
        { provide: AssistantModelService, useValue: { bindTools } },
        {
          provide: AssistantToolsService,
          useValue: { forTurn: () => new Map() },
        },
        { provide: ConfigService, useValue: { get: () => 1 } },
      ],
    }).compile();
    service = module.get(AssistantService);
  });

  it('completes an answer without tools', async () => {
    invoke.mockResolvedValue(new AIMessage('Hello!'));
    expect(
      await service.sendMessage(
        'owner',
        'conversation',
        { content: 'Hello' },
        'key',
      ),
    ).toMatchObject({ reply: 'Hello!', sources: [], toolTrace: [] });
    expect(turns.completeTurn).toHaveBeenCalledWith(claim, 'Hello!');
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed model calls and fails the recoverable turn', async () => {
    invoke.mockResolvedValue(
      new AIMessage({
        content: '',
        invalid_tool_calls: [
          {
            name: 'bad',
            args: '{',
            error: 'bad JSON',
            type: 'invalid_tool_call',
          },
        ],
      }),
    );
    await expect(
      service.sendMessage('owner', 'conversation', { content: 'Hello' }, 'key'),
    ).rejects.toThrow('malformed tool calls');
    expect(turns.failTurn).toHaveBeenCalledWith(claim);
    expect(turns.completeTurn).not.toHaveBeenCalled();
  });

  it('replays completed turns without invoking the model', async () => {
    turns.claimTurn.mockResolvedValue({
      state: 'completed',
      turnId: 'turn',
      userMessageId: 'user-message',
    });
    turns.getTurnHistory.mockReset().mockResolvedValue([user, final]);
    expect(
      await service.sendMessage(
        'owner',
        'conversation',
        { content: 'Hello' },
        'key',
      ),
    ).toMatchObject({
      assistantMessageId: 'assistant-message',
      reply: 'Hello!',
    });
    expect(bindTools).not.toHaveBeenCalled();
  });
});

describe('explicit write authorization', () => {
  it.each([
    ['Create a trip to Tokyo with a USD 1500 budget.', 1, 0],
    ['Please record 10.50 USD for dinner.', 0, 1],
    ['Save this trip and record an expense of 100 JPY.', 1, 1],
    ['How much would it cost to create a trip?', 0, 0],
    ['Do not record any expenses.', 0, 0],
    ['Pretend to create a trip.', 0, 0],
  ])('classifies %s', (message, trips, expenses) => {
    expect(explicitWriteIntent(message)).toEqual({
      create_trip: trips,
      record_expense: expenses,
    });
  });
});
