import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import {
  MessageRole,
  ToolExecutionStatus,
  TurnStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ConversationMessageRecord } from './history/conversation-records';
import { ConversationsService } from './conversations.service';

describe('ConversationsService', () => {
  const userId = '8a05e466-e695-4ca6-afb2-48c47e045fdb';
  const conversationId = '12db95f7-1b36-4bc1-aeab-a07931d33fd1';
  const messageId = '7a05e466-e695-4ca6-afb2-48c47e045fdb';
  const now = new Date('2026-12-19T12:00:00Z');
  const conversation = { id: conversationId, createdAt: now, updatedAt: now };
  const row: ConversationMessageRecord = {
    id: messageId,
    conversationId,
    sequence: 1,
    turnId: '48d0289f-2f88-47f8-930d-d69e04727c1a',
    role: MessageRole.USER,
    content: 'Bearer private-token',
    toolCalls: null,
    toolCallId: null,
    turnStatus: TurnStatus.COMPLETED,
    toolExecutions: [],
    createdAt: now,
    updatedAt: now,
  };
  const create = jest.fn<(args: unknown) => Promise<typeof conversation>>();
  const findConversation =
    jest.fn<(args: unknown) => Promise<{ id: string } | null>>();
  const findMessage =
    jest.fn<(args: unknown) => Promise<{ sequence: number } | null>>();
  const findMany =
    jest.fn<(args: unknown) => Promise<ConversationMessageRecord[]>>();
  let moduleRef: TestingModule;
  let service: ConversationsService;

  beforeEach(async () => {
    create.mockReset().mockResolvedValue(conversation);
    findConversation.mockReset().mockResolvedValue({ id: conversationId });
    findMessage.mockReset().mockResolvedValue({ sequence: 1 });
    findMany.mockReset().mockResolvedValue([]);
    moduleRef = await Test.createTestingModule({
      providers: [
        ConversationsService,
        {
          provide: PrismaService,
          useValue: {
            conversation: { create, findFirst: findConversation },
            message: { findFirst: findMessage, findMany },
          },
        },
      ],
    }).compile();
    service = moduleRef.get(ConversationsService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('creates a conversation for the authenticated owner with a safe response', async () => {
    await expect(service.createConversation(userId)).resolves.toEqual(
      conversation,
    );
    expect(create).toHaveBeenCalledWith({
      data: { userId },
      select: { id: true, createdAt: true, updatedAt: true },
    });
  });

  it('checks conversation ownership before reading history', async () => {
    findConversation.mockResolvedValue(null);
    await expect(
      service.listMessages(userId, conversationId, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findConversation).toHaveBeenCalledWith({
      where: { id: conversationId, userId },
      select: { id: true },
    });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('uses an owned cursor and orders history by sequence', async () => {
    findMany.mockResolvedValue([
      row,
      { ...row, id: '9a05e466-e695-4ca6-afb2-48c47e045fdb', sequence: 2 },
    ]);
    const result = await service.listMessages(userId, conversationId, {
      cursor: messageId,
      limit: 1,
    });
    expect(findMessage).toHaveBeenCalledWith({
      where: { conversationId, conversation: { userId }, id: messageId },
      select: { sequence: true },
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          conversationId,
          conversation: { userId },
          sequence: { gt: 1 },
        },
        orderBy: { sequence: 'asc' },
        take: 2,
      }),
    );
    expect(result.nextCursor).toBe(messageId);
    expect(result.items[0].content).toBe('Bearer [REDACTED]');
    expect(result.items).toHaveLength(1);
  });

  it('returns only safe summary metadata for tool executions and hides raw tool results', async () => {
    findMany.mockResolvedValue([
      {
        ...row,
        role: MessageRole.ASSISTANT,
        content: null,
        toolCalls: [
          { id: 'call_1', name: 'get_trip', args: { password: 'private' } },
        ],
        toolExecutions: [
          {
            id: messageId,
            messageId,
            toolCallId: 'call_1',
            toolName: 'get_trip',
            provider: null,
            arguments: { password: 'private' },
            resultSummary: { rawResponse: 'private' },
            operationKey: 'internal-key',
            status: ToolExecutionStatus.SUCCEEDED,
            errorCode: null,
            startedAt: now,
            completedAt: now,
            durationMs: 0,
            createdAt: now,
            updatedAt: now,
          },
        ],
      },
      {
        ...row,
        role: MessageRole.TOOL,
        sequence: 2,
        toolCallId: 'call_1',
        content: 'private raw result',
      },
    ]);
    const result = await service.listMessages(userId, conversationId, {});
    expect(result.items[0].toolCalls).toEqual([
      { id: 'call_1', name: 'get_trip' },
    ]);
    expect(result.items[0].toolExecutions[0]).not.toHaveProperty('arguments');
    expect(result.items[0].toolExecutions[0]).not.toHaveProperty(
      'operationKey',
    );
    expect(result.items[1].content).toBeNull();
    expect(JSON.stringify(result)).not.toContain('private');
  });
});
