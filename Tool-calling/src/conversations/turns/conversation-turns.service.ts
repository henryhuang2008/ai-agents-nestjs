import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { normalizeText } from '../../common/domain/domain-values';
import { operationKey, requestHash } from '../../common/idempotency';
import {
  MessageRole,
  Prisma,
  ToolExecutionStatus,
  TurnStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ConversationMessageRecord,
  conversationMessageSelect,
  ToolExecutionRecord,
  toolExecutionSelect,
} from '../history/conversation-records';
import {
  redactJson,
  redactJsonObject,
  redactText,
} from '../history/conversation-redaction';
import {
  ClaimTurnResult,
  PersistedToolCallInput,
  ToolResultInput,
  TurnClaim,
} from './conversation-turn.types';
import { ConversationsService } from '../conversations.service';
import { MAX_MESSAGE_LENGTH, SendMessageDto } from '../dto/send-message.dto';

export const TURN_LEASE_MS = 15 * 60 * 1000;

type LockedConversation = { id: string; nextSequence: number };
type TurnUserMessage = {
  id: string;
  turnId: string;
  updatedAt: Date;
  turnStatus: TurnStatus | null;
};

@Injectable()
export class ConversationTurnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationsService,
  ) {}

  async claimTurn(
    userId: string,
    conversationId: string,
    dto: SendMessageDto,
    idempotencyKey: unknown,
  ): Promise<ClaimTurnResult> {
    const key = operationKey(idempotencyKey);
    const content = normalizeText(dto.content, MAX_MESSAGE_LENGTH, 'content');
    const hash = requestHash({ content });

    return this.prisma.$transaction(async (tx) => {
      const conversation = await this.lockConversation(
        tx,
        userId,
        conversationId,
      );
      const scope = {
        conversationId,
        conversation: { userId },
        role: MessageRole.USER,
      };
      const existing = await tx.message.findFirst({
        where: { ...scope, requestKey: key },
        select: {
          id: true,
          turnId: true,
          sequence: true,
          requestHash: true,
          turnStatus: true,
          updatedAt: true,
        },
      });

      if (existing) {
        if (existing.requestHash !== hash)
          throw new ConflictException(
            'Idempotency-Key was already used with different input',
          );
        if (existing.turnStatus === TurnStatus.COMPLETED) {
          return {
            state: 'completed',
            turnId: existing.turnId,
            userMessageId: existing.id,
          };
        }
        if (
          existing.turnStatus === TurnStatus.PROCESSING &&
          !this.isExpired(existing.updatedAt)
        ) {
          throw new ConflictException(
            'Conversation turn is already processing',
          );
        }
        if (
          existing.turnStatus !== TurnStatus.FAILED &&
          existing.turnStatus !== TurnStatus.PROCESSING
        ) {
          throw new ConflictException('Conversation turn cannot be recovered');
        }

        const latest = await tx.message.findFirst({
          where: scope,
          orderBy: { sequence: 'desc' },
          select: { id: true },
        });
        if (latest?.id !== existing.id) {
          throw new ConflictException(
            'A later turn exists; this turn cannot be resumed',
          );
        }
        await this.assertNoOtherProcessingTurn(
          tx,
          userId,
          conversationId,
          existing.id,
        );
        const updated = await tx.message.update({
          where: { id: existing.id, ...scope },
          data: {
            turnStatus: TurnStatus.PROCESSING,
            updatedAt: this.nextVersion(existing.updatedAt),
          },
          select: { id: true, turnId: true, updatedAt: true, turnStatus: true },
        });
        return {
          state: 'claimed',
          resumed: true,
          claim: this.toClaim(userId, conversationId, updated),
        };
      }

      await this.assertNoOtherProcessingTurn(tx, userId, conversationId);
      const message = await tx.message.create({
        data: {
          conversation: { connect: { id: conversationId, userId } },
          sequence: conversation.nextSequence,
          turnId: randomUUID(),
          role: MessageRole.USER,
          content: redactText(content),
          requestKey: key,
          requestHash: hash,
          turnStatus: TurnStatus.PROCESSING,
        },
        select: { id: true, turnId: true, updatedAt: true, turnStatus: true },
      });
      await this.advanceSequence(tx, userId, conversationId);
      return {
        state: 'claimed',
        resumed: false,
        claim: this.toClaim(userId, conversationId, message),
      };
    });
  }

  async renewTurn(claim: TurnClaim): Promise<TurnClaim> {
    return this.withClaim(
      claim,
      async (tx, _conversation, turn) => {
        const running = await tx.toolExecution.count({
          where: {
            ...this.traceScope(claim),
            status: ToolExecutionStatus.RUNNING,
          },
        });
        if (running)
          throw new ConflictException('A tool execution is still running');
        const updated = await tx.message.update({
          where: {
            id: turn.id,
            conversationId: claim.conversationId,
            conversation: { userId: claim.userId },
          },
          data: { updatedAt: this.nextVersion(turn.updatedAt) },
          select: { id: true, turnId: true, updatedAt: true, turnStatus: true },
        });
        return this.toClaim(claim.userId, claim.conversationId, updated);
      },
      true,
    );
  }

  async appendToolCalls(
    claim: TurnClaim,
    content: string | null,
    calls: PersistedToolCallInput[],
  ): Promise<ConversationMessageRecord> {
    if (
      calls.length === 0 ||
      new Set(calls.map((call) => call.id)).size !== calls.length
    ) {
      throw new BadRequestException(
        'Assistant tool calls must have distinct IDs',
      );
    }
    const prepared = calls.map((call) => {
      if (
        !call.id.trim() ||
        call.id.length > 128 ||
        !call.name.trim() ||
        call.name.length > 100
      ) {
        throw new BadRequestException('Invalid tool call ID or name');
      }
      return {
        id: call.id,
        name: call.name,
        args: redactJsonObject(call.args),
        provider: call.provider
          ? redactText(normalizeText(call.provider, 100, 'provider')).slice(
              0,
              100,
            )
          : undefined,
        operationKey:
          call.operationKey === undefined
            ? undefined
            : operationKey(call.operationKey),
      };
    });

    return this.withClaim(claim, async (tx, conversation) => {
      await this.assertAllToolsResolved(tx, claim);
      const message = await tx.message.create({
        data: {
          conversation: {
            connect: { id: claim.conversationId, userId: claim.userId },
          },
          sequence: conversation.nextSequence,
          turnId: claim.turnId,
          role: MessageRole.ASSISTANT,
          content: content === null ? null : redactText(content),
          toolCalls: prepared.map(({ id, name, args }) => ({ id, name, args })),
          toolExecutions: {
            create: prepared.map(
              ({ id, name, args, provider, operationKey }) => ({
                toolCallId: id,
                toolName: name,
                arguments: args,
                provider,
                operationKey,
              }),
            ),
          },
        },
        select: conversationMessageSelect,
      });
      await this.advanceSequence(tx, claim.userId, claim.conversationId);
      return message;
    });
  }

  async startToolExecution(
    claim: TurnClaim,
    assistantMessageId: string,
    toolCallId: string,
  ): Promise<{
    state: 'started' | 'completed';
    execution: ToolExecutionRecord;
  }> {
    return this.withClaim(claim, async (tx) => {
      const trace = await this.findTrace(
        tx,
        claim,
        assistantMessageId,
        toolCallId,
      );
      if (
        trace.status === ToolExecutionStatus.SUCCEEDED ||
        trace.status === ToolExecutionStatus.FAILED
      ) {
        return { state: 'completed', execution: trace };
      }
      if (
        trace.status === ToolExecutionStatus.RUNNING &&
        trace.startedAt &&
        trace.startedAt >= claim.version
      ) {
        throw new ConflictException('Tool execution is already running');
      }
      const execution = await tx.toolExecution.update({
        where: { id: trace.id, ...this.traceScope(claim) },
        data: {
          status: ToolExecutionStatus.RUNNING,
          startedAt: new Date(Math.max(Date.now(), claim.version.getTime())),
          completedAt: null,
          durationMs: null,
          errorCode: null,
        },
        select: toolExecutionSelect,
      });
      return { state: 'started', execution };
    });
  }

  async finishToolExecution(
    claim: TurnClaim,
    assistantMessageId: string,
    toolCallId: string,
    input: ToolResultInput,
  ): Promise<ConversationMessageRecord> {
    const serialized = JSON.stringify(redactJson(input.result));
    const summary = redactJsonObject(input.summary);
    const errorCode = input.errorCode
      ? redactText(normalizeText(input.errorCode, 100, 'errorCode')).slice(
          0,
          100,
        )
      : null;
    const status = errorCode
      ? ToolExecutionStatus.FAILED
      : ToolExecutionStatus.SUCCEEDED;

    return this.withClaim(claim, async (tx, conversation) => {
      const trace = await this.findTrace(
        tx,
        claim,
        assistantMessageId,
        toolCallId,
      );
      if (
        trace.status === ToolExecutionStatus.SUCCEEDED ||
        trace.status === ToolExecutionStatus.FAILED
      ) {
        const assistant = await tx.message.findFirst({
          where: {
            id: assistantMessageId,
            ...this.messageScope(claim),
            role: MessageRole.ASSISTANT,
          },
          select: { sequence: true },
        });
        if (!assistant)
          throw new NotFoundException('Assistant message was not found');
        const existing = await tx.message.findFirst({
          where: {
            ...this.messageScope(claim),
            role: MessageRole.TOOL,
            toolCallId,
            sequence: { gt: assistant.sequence },
          },
          orderBy: { sequence: 'asc' },
          select: conversationMessageSelect,
        });
        if (
          !existing ||
          existing.content !== serialized ||
          trace.status !== status ||
          trace.errorCode !== errorCode
        ) {
          throw new ConflictException(
            'Tool call already has a different result',
          );
        }
        return existing;
      }

      if (
        trace.status !== ToolExecutionStatus.RUNNING ||
        !trace.startedAt ||
        trace.startedAt < claim.version
      ) {
        throw new ConflictException(
          'Tool execution must be started by the active turn',
        );
      }
      const completedAt = new Date(
        Math.max(Date.now(), trace.startedAt.getTime()),
      );
      await tx.toolExecution.update({
        where: { id: trace.id, ...this.traceScope(claim) },
        data: {
          status,
          resultSummary: summary,
          errorCode,
          provider: input.provider
            ? redactText(normalizeText(input.provider, 100, 'provider')).slice(
                0,
                100,
              )
            : undefined,
          completedAt,
          durationMs: completedAt.getTime() - trace.startedAt.getTime(),
        },
      });
      const message = await tx.message.create({
        data: {
          conversation: {
            connect: { id: claim.conversationId, userId: claim.userId },
          },
          sequence: conversation.nextSequence,
          turnId: claim.turnId,
          role: MessageRole.TOOL,
          content: serialized,
          toolCallId,
        },
        select: conversationMessageSelect,
      });
      await this.advanceSequence(tx, claim.userId, claim.conversationId);
      return message;
    });
  }

  async completeTurn(
    claim: TurnClaim,
    content: string,
  ): Promise<ConversationMessageRecord> {
    const reply = content.trim();
    if (!reply)
      throw new BadRequestException('Assistant reply must not be empty');
    return this.withClaim(claim, async (tx, conversation, turn) => {
      await this.assertAllToolsResolved(tx, claim);
      const message = await tx.message.create({
        data: {
          conversation: {
            connect: { id: claim.conversationId, userId: claim.userId },
          },
          sequence: conversation.nextSequence,
          turnId: claim.turnId,
          role: MessageRole.ASSISTANT,
          content: redactText(reply),
        },
        select: conversationMessageSelect,
      });
      await this.advanceSequence(tx, claim.userId, claim.conversationId);
      await tx.message.update({
        where: {
          id: turn.id,
          ...this.messageScope(claim),
          role: MessageRole.USER,
        },
        data: {
          turnStatus: TurnStatus.COMPLETED,
          updatedAt: this.nextVersion(turn.updatedAt),
        },
      });
      return message;
    });
  }

  async failTurn(claim: TurnClaim): Promise<void> {
    await this.withClaim(
      claim,
      async (tx, _conversation, turn) => {
        await tx.message.update({
          where: {
            id: turn.id,
            ...this.messageScope(claim),
            role: MessageRole.USER,
          },
          data: {
            turnStatus: TurnStatus.FAILED,
            updatedAt: this.nextVersion(turn.updatedAt),
          },
        });
        await tx.conversation.update({
          where: { id: claim.conversationId, userId: claim.userId },
          data: { updatedAt: new Date() },
        });
      },
      true,
    );
  }

  async getTurnHistory(
    userId: string,
    conversationId: string,
    turnId: string,
  ): Promise<ConversationMessageRecord[]> {
    await this.conversations.assertOwnedConversation(userId, conversationId);
    const messages = await this.prisma.message.findMany({
      where: { conversationId, turnId, conversation: { userId } },
      orderBy: { sequence: 'asc' },
      select: conversationMessageSelect,
    });
    if (!messages.length)
      throw new NotFoundException('Conversation turn was not found');
    return messages;
  }

  async getModelHistory(
    userId: string,
    conversationId: string,
    activeTurnId?: string,
  ): Promise<ConversationMessageRecord[]> {
    await this.conversations.assertOwnedConversation(userId, conversationId);
    const scope = { conversationId, conversation: { userId } };
    const turns = await this.prisma.message.findMany({
      where: {
        ...scope,
        role: MessageRole.USER,
        OR: [
          { turnStatus: TurnStatus.COMPLETED },
          ...(activeTurnId
            ? [{ turnId: activeTurnId, turnStatus: TurnStatus.PROCESSING }]
            : []),
        ],
      },
      select: { turnId: true, turnStatus: true },
    });
    if (
      activeTurnId &&
      !turns.some(
        (turn) =>
          turn.turnId === activeTurnId &&
          turn.turnStatus === TurnStatus.PROCESSING,
      )
    ) {
      throw new ConflictException('Active conversation turn was not found');
    }
    return this.prisma.message.findMany({
      where: { ...scope, turnId: { in: turns.map((turn) => turn.turnId) } },
      orderBy: { sequence: 'asc' },
      select: conversationMessageSelect,
    });
  }

  private async withClaim<T>(
    claim: TurnClaim,
    work: (
      tx: Prisma.TransactionClient,
      conversation: LockedConversation,
      turn: TurnUserMessage,
    ) => Promise<T>,
    allowExpired = false,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const conversation = await this.lockConversation(
        tx,
        claim.userId,
        claim.conversationId,
      );
      const turn = await tx.message.findFirst({
        where: {
          id: claim.userMessageId,
          ...this.messageScope(claim),
          role: MessageRole.USER,
        },
        select: { id: true, turnId: true, updatedAt: true, turnStatus: true },
      });
      if (
        !turn ||
        turn.turnStatus !== TurnStatus.PROCESSING ||
        turn.updatedAt.getTime() !== claim.version.getTime() ||
        (!allowExpired && this.isExpired(turn.updatedAt))
      ) {
        throw new ConflictException(
          'Conversation turn claim is no longer active',
        );
      }
      return work(tx, conversation, turn);
    });
  }

  private async lockConversation(
    tx: Prisma.TransactionClient,
    userId: string,
    conversationId: string,
  ): Promise<LockedConversation> {
    const rows = await tx.$queryRaw<LockedConversation[]>`
      SELECT "id", "nextSequence"
      FROM "Conversation"
      WHERE "id" = ${conversationId}::uuid AND "userId" = ${userId}::uuid
      FOR UPDATE
    `;
    if (!rows[0]) throw new NotFoundException('Conversation was not found');
    return rows[0];
  }

  private async assertNoOtherProcessingTurn(
    tx: Prisma.TransactionClient,
    userId: string,
    conversationId: string,
    exceptId?: string,
  ): Promise<void> {
    const active = await tx.message.findFirst({
      where: {
        conversationId,
        conversation: { userId },
        role: MessageRole.USER,
        turnStatus: TurnStatus.PROCESSING,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (active)
      throw new ConflictException(
        'Another conversation turn is already processing',
      );
  }

  private async assertAllToolsResolved(
    tx: Prisma.TransactionClient,
    claim: TurnClaim,
  ): Promise<void> {
    const pending = await tx.toolExecution.count({
      where: {
        ...this.traceScope(claim),
        status: {
          in: [ToolExecutionStatus.PENDING, ToolExecutionStatus.RUNNING],
        },
      },
    });
    if (pending)
      throw new ConflictException(
        'Finish all tool calls before appending an assistant response',
      );
  }

  private async findTrace(
    tx: Prisma.TransactionClient,
    claim: TurnClaim,
    assistantMessageId: string,
    toolCallId: string,
  ): Promise<ToolExecutionRecord> {
    const trace = await tx.toolExecution.findFirst({
      where: {
        ...this.traceScope(claim),
        messageId: assistantMessageId,
        toolCallId,
      },
      select: toolExecutionSelect,
    });
    if (!trace) throw new NotFoundException('Tool execution was not found');
    return trace;
  }

  private async advanceSequence(
    tx: Prisma.TransactionClient,
    userId: string,
    conversationId: string,
  ): Promise<void> {
    await tx.conversation.update({
      where: { id: conversationId, userId },
      data: { nextSequence: { increment: 1 } },
    });
  }

  private messageScope(claim: TurnClaim) {
    return {
      conversationId: claim.conversationId,
      turnId: claim.turnId,
      conversation: { userId: claim.userId },
    };
  }

  private traceScope(claim: TurnClaim) {
    return {
      message: { ...this.messageScope(claim), role: MessageRole.ASSISTANT },
    };
  }

  private isExpired(version: Date): boolean {
    return Date.now() - version.getTime() >= TURN_LEASE_MS;
  }

  private nextVersion(previous: Date): Date {
    return new Date(Math.max(Date.now(), previous.getTime() + 1));
  }

  private toClaim(
    userId: string,
    conversationId: string,
    turn: TurnUserMessage,
  ): TurnClaim {
    return {
      userId,
      conversationId,
      turnId: turn.turnId,
      userMessageId: turn.id,
      version: turn.updatedAt,
    };
  }
}
