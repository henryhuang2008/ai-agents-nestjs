import {
  ConflictException,
  INestApplication,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NodeAdapter } from '@nestjs/platform-node';
import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/app.setup';
import {
  ConversationTurnsService,
  TURN_LEASE_MS,
} from '../src/conversations/turns/conversation-turns.service';
import {
  ClaimTurnResult,
  TurnClaim,
} from '../src/conversations/turns/conversation-turn.types';
import { ConversationResponseDto } from '../src/conversations/dto/conversation-response.dto';
import { MessageHistoryPageDto } from '../src/conversations/dto/message-history-response.dto';
import {
  MessageRole,
  ToolExecutionStatus,
  TurnStatus,
} from '@generated-prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';

const describeWithDatabase = process.env.TEST_DATABASE_URL
  ? describe
  : describe.skip;

describeWithDatabase(
  'Conversation history and turn storage (PostgreSQL e2e)',
  () => {
    jest.setTimeout(60000);
    let app: INestApplication;
    let prisma: PrismaService;
    let turns: ConversationTurnsService;
    let ownerToken: string;
    let otherToken: string;
    let ownerId: string;
    let otherId: string;
    const emails = [
      `stage6-${randomUUID()}@example.invalid`,
      `stage6-${randomUUID()}@example.invalid`,
    ];
    const password = 'isolated-stage6-test-password';

    function client() {
      return request(app.getHttpServer() as Parameters<typeof request>[0]);
    }

    function bearer(token: string) {
      return `Bearer ${token}`;
    }

    async function createConversation() {
      const response = await client()
        .post('/conversations')
        .set('Authorization', bearer(ownerToken))
        .expect(201);
      return response.body as ConversationResponseDto;
    }

    function activeClaim(result: ClaimTurnResult): TurnClaim {
      if (result.state !== 'claimed')
        throw new Error('Expected a newly active turn');
      return result.claim;
    }

    async function claim(conversationId: string, content: string, key: string) {
      return activeClaim(
        await turns.claimTurn(ownerId, conversationId, { content }, key),
      );
    }

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      app = moduleRef.createNestApplication(new NodeAdapter());
      configureApplication(app);
      await app.init();
      prisma = app.get(PrismaService);
      turns = app.get(ConversationTurnsService);

      const tokens: string[] = [];
      const ids: string[] = [];
      for (const email of emails) {
        const user = await client()
          .post('/auth/register')
          .send({ email, password })
          .expect(201);
        ids.push((user.body as { id: string }).id);
        const login = await client()
          .post('/auth/login')
          .send({ email, password })
          .expect(200);
        tokens.push((login.body as { accessToken: string }).accessToken);
      }
      [ownerId, otherId] = ids;
      [ownerToken, otherToken] = tokens;
    });

    afterAll(async () => {
      try {
        if (prisma) {
          const users = await prisma.user.findMany({
            where: { email: { in: emails } },
            select: { id: true },
          });
          const ids = users.map((user) => user.id);
          await prisma.$transaction([
            prisma.conversation.deleteMany({ where: { userId: { in: ids } } }),
            prisma.user.deleteMany({ where: { id: { in: ids } } }),
          ]);
        }
      } finally {
        await app?.close();
      }
    });

    it('creates an owned conversation and protects history and IDs', async () => {
      await client().post('/conversations').expect(401);
      const conversation = await createConversation();
      expect(conversation).not.toHaveProperty('userId');
      const stored = await prisma.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
      });
      expect(stored.userId).toBe(ownerId);
      const messages = await client()
        .get(`/conversations/${conversation.id}/messages`)
        .set('Authorization', bearer(ownerToken))
        .expect(200);
      expect(messages.body).toEqual({ items: [], nextCursor: null });
      await client()
        .get(`/conversations/${conversation.id}/messages`)
        .expect(401);
      await client()
        .get(`/conversations/${conversation.id}/messages`)
        .set('Authorization', bearer(otherToken))
        .expect(404);
      await client()
        .get('/conversations/not-a-uuid/messages')
        .set('Authorization', bearer(ownerToken))
        .expect(400);
      await client()
        .get(`/conversations/${conversation.id}/messages?limit=0`)
        .set('Authorization', bearer(ownerToken))
        .expect(400);
      await expect(
        turns.claimTurn(
          otherId,
          conversation.id,
          { content: 'unowned' },
          'key',
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('serializes simultaneous turn claims and makes completed retries idempotent', async () => {
      const conversation = await createConversation();
      const firstKey = 'first-key';
      const secondKey = 'second-key';
      const requests = await Promise.allSettled([
        turns.claimTurn(
          ownerId,
          conversation.id,
          { content: 'First' },
          firstKey,
        ),
        turns.claimTurn(
          ownerId,
          conversation.id,
          { content: 'Second' },
          secondKey,
        ),
      ]);
      const winners = requests.flatMap((result, index) =>
        result.status === 'fulfilled' ? [{ result: result.value, index }] : [],
      );
      expect(winners).toHaveLength(1);
      const winner = activeClaim(winners[0].result);
      const key = winners[0].index === 0 ? firstKey : secondKey;
      const content = winners[0].index === 0 ? 'First' : 'Second';

      expect(
        await prisma.message.count({
          where: { conversationId: conversation.id },
        }),
      ).toBe(1);
      await expect(
        turns.claimTurn(ownerId, conversation.id, { content }, key),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(
        turns.claimTurn(ownerId, conversation.id, { content: 'Changed' }, key),
      ).rejects.toBeInstanceOf(ConflictException);
      await turns.completeTurn(winner, 'First final answer');

      const replay = await turns.claimTurn(
        ownerId,
        conversation.id,
        { content: ` ${content} ` },
        key,
      );
      expect(replay).toEqual({
        state: 'completed',
        turnId: winner.turnId,
        userMessageId: winner.userMessageId,
      });
      expect(
        await prisma.message.count({
          where: { conversationId: conversation.id },
        }),
      ).toBe(2);

      const next = await claim(conversation.id, 'A later turn', 'next-key');
      await turns.completeTurn(next, 'Next final');
      const stored = await prisma.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
      });
      expect(stored.nextSequence).toBe(5);
    });

    it('persists tool calls, correlated results and sanitized traces in conversation sequence order', async () => {
      const conversation = await createConversation();
      const turn = await claim(
        conversation.id,
        'Check the weather. Bearer private-credential',
        'weather',
      );
      const assistant = await turns.appendToolCalls(turn, null, [
        {
          id: 'call_weather',
          name: 'get_weather_forecast',
          args: { city: 'Tokyo', apiKey: 'private-credential' },
          provider: 'Open-Meteo',
          operationKey: 'stable-weather',
        },
        {
          id: 'call_holidays',
          name: 'get_public_holidays',
          args: { countryCode: 'JP' },
          provider: 'Nager.Date',
        },
      ]);
      expect(assistant.sequence).toBe(2);
      expect(
        assistant.toolExecutions.map((execution) => execution.status),
      ).toEqual([ToolExecutionStatus.PENDING, ToolExecutionStatus.PENDING]);
      await expect(
        turns.completeTurn(turn, 'Premature final'),
      ).rejects.toBeInstanceOf(ConflictException);
      await Promise.all([
        turns.startToolExecution(turn, assistant.id, 'call_weather'),
        turns.startToolExecution(turn, assistant.id, 'call_holidays'),
      ]);
      await expect(
        turns.startToolExecution(turn, assistant.id, 'call_weather'),
      ).rejects.toBeInstanceOf(ConflictException);

      const weather = {
        result: { data: 'Fine weather', token: 'private-credential' },
        summary: {
          temperature: 20,
          headers: { authorization: 'private-credential' },
        },
      };
      const [weatherMessage] = await Promise.all([
        turns.finishToolExecution(turn, assistant.id, 'call_weather', weather),
        turns.finishToolExecution(turn, assistant.id, 'call_holidays', {
          result: { error: 'Temporarily unavailable' },
          summary: { available: false },
          errorCode: 'PROVIDER_UNAVAILABLE',
        }),
      ]);
      const retriedResult = await turns.finishToolExecution(
        turn,
        assistant.id,
        'call_weather',
        weather,
      );
      expect(retriedResult.id).toBe(weatherMessage.id);
      await expect(
        turns.finishToolExecution(turn, assistant.id, 'call_weather', {
          result: { data: 'Changed' },
          summary: {},
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      await turns.completeTurn(
        turn,
        'Weather is fine. Holidays provider is unavailable.',
      );

      const internal = await turns.getTurnHistory(
        ownerId,
        conversation.id,
        turn.turnId,
      );
      expect(internal.map((message) => message.sequence)).toEqual([
        1, 2, 3, 4, 5,
      ]);
      expect(internal[0]).toMatchObject({
        role: MessageRole.USER,
        turnStatus: TurnStatus.COMPLETED,
        content: 'Check the weather. Bearer [REDACTED]',
      });
      const weatherTrace = internal[1].toolExecutions.find(
        (trace) => trace.toolCallId === 'call_weather',
      );
      expect(weatherTrace).toMatchObject({
        status: ToolExecutionStatus.SUCCEEDED,
        arguments: { city: 'Tokyo', apiKey: '[REDACTED]' },
        resultSummary: { temperature: 20, headers: '[REDACTED]' },
        operationKey: 'stable-weather',
      });
      expect(weatherTrace?.durationMs).toBeGreaterThanOrEqual(0);
      expect(
        internal[1].toolExecutions.find(
          (trace) => trace.toolCallId === 'call_holidays',
        ),
      ).toMatchObject({
        status: ToolExecutionStatus.FAILED,
        errorCode: 'PROVIDER_UNAVAILABLE',
      });
      expect(
        internal
          .filter((message) => message.role === MessageRole.TOOL)
          .map((message) => message.toolCallId)
          .sort(),
      ).toEqual(['call_holidays', 'call_weather']);
      expect(JSON.stringify(internal)).not.toContain('private-credential');
      expect(
        (await turns.getModelHistory(ownerId, conversation.id)).map(
          (message) => message.id,
        ),
      ).toEqual(internal.map((message) => message.id));

      const firstPage = await client()
        .get(`/conversations/${conversation.id}/messages?limit=2`)
        .set('Authorization', bearer(ownerToken))
        .expect(200);
      const first = firstPage.body as MessageHistoryPageDto;
      expect(first.items.map((message) => message.sequence)).toEqual([1, 2]);
      expect(first.nextCursor).toBe(first.items[1].id);
      expect(first.items[1].toolExecutions).toHaveLength(2);
      expect(first.items[1].toolExecutions[0]).not.toHaveProperty('arguments');
      expect(JSON.stringify(first)).not.toContain('private-credential');
      const remaining = await client()
        .get(`/conversations/${conversation.id}/messages`)
        .query({ limit: 10, cursor: first.nextCursor })
        .set('Authorization', bearer(ownerToken))
        .expect(200);
      const next = remaining.body as MessageHistoryPageDto;
      expect(next.items.map((message) => message.sequence)).toEqual([3, 4, 5]);
      expect(
        next.items
          .filter((message) => message.role === MessageRole.TOOL)
          .every((message) => message.content === null),
      ).toBe(true);
      expect(next.nextCursor).toBeNull();
      await expect(
        turns.getTurnHistory(otherId, conversation.id, turn.turnId),
      ).rejects.toBeInstanceOf(NotFoundException);
      const otherConversation = await createConversation();
      await client()
        .get(`/conversations/${otherConversation.id}/messages`)
        .query({ cursor: first.nextCursor })
        .set('Authorization', bearer(ownerToken))
        .expect(404);
    });

    it('reclaims failed latest turns and fences previous workers without creating duplicate tool traces', async () => {
      const conversation = await createConversation();
      const old = await claim(conversation.id, 'Record dinner', 'write-key');
      const assistant = await turns.appendToolCalls(old, null, [
        {
          id: 'record_1',
          name: 'record_expense',
          args: { amount: '10' },
          operationKey: 'stable-operation',
        },
      ]);
      await turns.startToolExecution(old, assistant.id, 'record_1');
      await turns.failTurn(old);

      const resumedResult = await turns.claimTurn(
        ownerId,
        conversation.id,
        { content: 'Record dinner' },
        'write-key',
      );
      expect(resumedResult).toMatchObject({ state: 'claimed', resumed: true });
      const resumed = activeClaim(resumedResult);
      expect(resumed.turnId).toBe(old.turnId);
      expect(resumed.version.getTime()).toBeGreaterThan(old.version.getTime());
      await expect(
        turns.finishToolExecution(old, assistant.id, 'record_1', {
          result: { ok: true },
          summary: {},
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      const restarted = await turns.startToolExecution(
        resumed,
        assistant.id,
        'record_1',
      );
      expect(restarted.execution.operationKey).toBe('stable-operation');
      await turns.finishToolExecution(resumed, assistant.id, 'record_1', {
        result: { ok: true },
        summary: { ok: true },
      });
      await turns.completeTurn(resumed, 'Recorded.');
      const messages = await turns.getTurnHistory(
        ownerId,
        conversation.id,
        old.turnId,
      );
      expect(messages).toHaveLength(4);
      expect(messages[1].toolExecutions).toHaveLength(1);
      expect(messages[0].turnStatus).toBe(TurnStatus.COMPLETED);
    });

    it('recovers expired claims, renews the lease, and rejects resuming an earlier failed turn', async () => {
      const conversation = await createConversation();
      const old = await claim(conversation.id, 'Old claim', 'old');
      await prisma.message.update({
        where: { id: old.userMessageId },
        data: { updatedAt: new Date(Date.now() - TURN_LEASE_MS - 1000) },
      });
      await expect(
        turns.claimTurn(
          ownerId,
          conversation.id,
          { content: 'Another' },
          'other',
        ),
      ).rejects.toBeInstanceOf(ConflictException);

      const recovered = await claim(conversation.id, 'Old claim', 'old');
      await expect(turns.completeTurn(old, 'Stale')).rejects.toBeInstanceOf(
        ConflictException,
      );
      const renewed = await turns.renewTurn(recovered);
      expect(renewed.version.getTime()).toBeGreaterThan(
        recovered.version.getTime(),
      );
      await expect(
        turns.completeTurn(recovered, 'Stale lease'),
      ).rejects.toBeInstanceOf(ConflictException);
      await turns.completeTurn(renewed, 'Recovered.');

      const failed = await claim(conversation.id, 'Failed turn', 'failed');
      await turns.appendToolCalls(failed, null, [
        { id: 'not_done', name: 'get_trip', args: {} },
      ]);
      await turns.failTurn(failed);
      const next = await claim(conversation.id, 'Next turn', 'next');
      const modelHistory = await turns.getModelHistory(
        ownerId,
        conversation.id,
        next.turnId,
      );
      expect(modelHistory.map((message) => message.turnId)).toEqual([
        old.turnId,
        old.turnId,
        next.turnId,
      ]);
      await expect(
        turns.claimTurn(
          ownerId,
          conversation.id,
          { content: 'Failed turn' },
          'failed',
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      await turns.completeTurn(next, 'Next completed.');
    });

    it('publishes JWT-protected conversation endpoints in Swagger', async () => {
      const response = await client().get('/docs-json').expect(200);
      expect(response.body).toMatchObject({
        paths: {
          '/conversations': { post: { security: [{ bearer: [] }] } },
          '/conversations/{id}/messages': {
            get: { security: [{ bearer: [] }] },
          },
        },
      });
    });
  },
);
