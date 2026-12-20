import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { requestHash } from '../../common/idempotency';
import { TurnStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ConversationTurnsService,
  TURN_LEASE_MS,
} from './conversation-turns.service';
import { ConversationsService } from '../conversations.service';

describe('ConversationTurnsService', () => {
  const userId = '8a05e466-e695-4ca6-afb2-48c47e045fdb';
  const conversationId = '12db95f7-1b36-4bc1-aeab-a07931d33fd1';
  const messageId = '7a05e466-e695-4ca6-afb2-48c47e045fdb';
  const turnId = '48d0289f-2f88-47f8-930d-d69e04727c1a';
  const dto = { content: 'Check Tokyo' };
  const row = {
    id: messageId,
    turnId,
    sequence: 1,
    requestHash: requestHash(dto),
    turnStatus: TurnStatus.PROCESSING as TurnStatus,
    updatedAt: new Date(),
  };
  const queryRaw =
    jest.fn<
      (...args: unknown[]) => Promise<{ id: string; nextSequence: number }[]>
    >();
  const findFirst =
    jest.fn<(args: unknown) => Promise<typeof row | { id: string } | null>>();
  const create = jest.fn<(args: unknown) => Promise<typeof row>>();
  const update = jest.fn<(args: unknown) => Promise<typeof row>>();
  const updateConversation = jest.fn<(args: unknown) => Promise<unknown>>();
  const tx = {
    $queryRaw: queryRaw,
    message: { findFirst, create, update },
    conversation: { update: updateConversation },
  };
  const transaction =
    jest.fn<
      (work: (client: typeof tx) => Promise<unknown>) => Promise<unknown>
    >();
  let moduleRef: TestingModule;
  let service: ConversationTurnsService;

  beforeEach(async () => {
    queryRaw
      .mockReset()
      .mockResolvedValue([{ id: conversationId, nextSequence: 1 }]);
    findFirst.mockReset().mockResolvedValue(null);
    create.mockReset().mockResolvedValue(row);
    update.mockReset().mockResolvedValue(row);
    updateConversation.mockReset().mockResolvedValue({});
    transaction.mockReset().mockImplementation((work) => work(tx));
    moduleRef = await Test.createTestingModule({
      providers: [
        ConversationTurnsService,
        { provide: PrismaService, useValue: { $transaction: transaction } },
        { provide: ConversationsService, useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(ConversationTurnsService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('locks the owned conversation and creates a turn and sequence atomically', async () => {
    const result = await service.claimTurn(
      userId,
      conversationId,
      { content: ' Check Tokyo ' },
      'key',
    );
    expect(result).toMatchObject({
      state: 'claimed',
      resumed: false,
      claim: { userId, conversationId, turnId, userMessageId: messageId },
    });
    expect(queryRaw.mock.calls[0].slice(1)).toEqual([conversationId, userId]);
    const call = create.mock.calls[0][0] as { data: unknown };
    expect(call.data).toMatchObject({
      conversation: { connect: { id: conversationId, userId } },
      sequence: 1,
      content: dto.content,
      requestKey: 'key',
      requestHash: requestHash(dto),
      turnStatus: TurnStatus.PROCESSING,
    });
    expect(updateConversation).toHaveBeenCalledWith({
      where: { id: conversationId, userId },
      data: { nextSequence: { increment: 1 } },
    });
  });

  it('returns a completed replay and rejects a different normalized request', async () => {
    findFirst.mockResolvedValue({ ...row, turnStatus: TurnStatus.COMPLETED });
    await expect(
      service.claimTurn(userId, conversationId, dto, 'key'),
    ).resolves.toEqual({
      state: 'completed',
      turnId,
      userMessageId: messageId,
    });
    await expect(
      service.claimTurn(
        userId,
        conversationId,
        { content: 'Different' },
        'key',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
    expect(updateConversation).not.toHaveBeenCalled();
  });

  it('rejects an active identical claim or a different key while another turn is processing', async () => {
    findFirst.mockResolvedValue({ ...row, updatedAt: new Date() });
    await expect(
      service.claimTurn(userId, conversationId, dto, 'key'),
    ).rejects.toBeInstanceOf(ConflictException);
    findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: messageId });
    await expect(
      service.claimTurn(userId, conversationId, dto, 'other-key'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
  });

  it('reclaims an expired latest turn with a new claim version', async () => {
    const expired = new Date(Date.now() - TURN_LEASE_MS - 1);
    const fresh = { ...row, updatedAt: new Date() };
    findFirst
      .mockResolvedValueOnce({ ...row, updatedAt: expired })
      .mockResolvedValueOnce({ id: messageId })
      .mockResolvedValueOnce(null);
    update.mockResolvedValue(fresh);
    const result = await service.claimTurn(userId, conversationId, dto, 'key');
    expect(result).toMatchObject({
      state: 'claimed',
      resumed: true,
      claim: { version: fresh.updatedAt },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('does not access messages when the owner-scoped lock finds no conversation', async () => {
    queryRaw.mockResolvedValue([]);
    await expect(
      service.claimTurn(userId, conversationId, dto, 'key'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('rejects a stale claim before attempting to complete a turn', async () => {
    findFirst.mockResolvedValue({
      ...row,
      updatedAt: new Date('2026-12-19T12:01:00Z'),
    });
    await expect(
      service.completeTurn(
        {
          userId,
          conversationId,
          turnId,
          userMessageId: messageId,
          version: new Date('2026-12-19T12:00:00Z'),
        },
        'Final',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(create).not.toHaveBeenCalled();
  });
});
