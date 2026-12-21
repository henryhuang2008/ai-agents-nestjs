import { BadGatewayException, HttpException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SystemMessage } from '@langchain/core/messages';
import { Environment } from '../config/environment';
import {
  ConversationMessageRecord,
  toToolTrace,
} from '../conversations/history/conversation-records';
import { redactJsonObject } from '../conversations/history/conversation-redaction';
import { ConversationTurnsService } from '../conversations/turns/conversation-turns.service';
import {
  PersistedToolCallInput,
  TurnClaim,
} from '../conversations/turns/conversation-turn.types';
import { SendMessageDto } from '../conversations/dto/send-message.dto';
import { SendMessageResponseDto } from '../conversations/dto/send-message-response.dto';
import { MessageRole, ToolExecutionStatus } from '@generated-prisma/client';
import { AssistantModelService } from './model/assistant-model.service';
import { parseCalls, reconstructMessages } from './messages/assistant-messages';
import { assistantInstructions } from './model/assistant-prompt';
import {
  AssistantToolResult,
  ModelToolCall,
  toolResultSchema,
} from './tools/assistant-tools.schemas';
import {
  AssistantToolsService,
  RegisteredTool,
} from './tools/assistant-tools.service';
import { explicitWriteIntent, WriteToolName } from './tools/write-intent';

const MAX_CALLS_PER_BATCH = 10;
type Registry = Map<string, RegisteredTool>;
type TurnContext = {
  userId: string;
  conversationId: string;
  claim: TurnClaim;
};

function failure(code: string, message: string): AssistantToolResult {
  return { ok: false, error: { code, message } };
}

function toolFailure(error: unknown): AssistantToolResult {
  const status = error instanceof HttpException ? error.getStatus() : 500;
  switch (status) {
    case 400:
      return failure(
        'BAD_REQUEST',
        'Tool input was rejected. Check the requested values.',
      );
    case 403:
      return failure('FORBIDDEN', 'This operation is forbidden.');
    case 404:
      return failure('NOT_FOUND', 'The requested resource was not found.');
    case 409:
      return failure(
        'CONFLICT',
        'The requested operation conflicts with existing data.',
      );
    case 502:
    case 503:
    case 504:
      return failure(
        'PROVIDER_UNAVAILABLE',
        'The data provider is temporarily unavailable.',
      );
    default:
      return failure(
        'TOOL_ERROR',
        'The tool could not complete the operation.',
      );
  }
}

function unresolved(status: ToolExecutionStatus): boolean {
  return (
    status === ToolExecutionStatus.PENDING ||
    status === ToolExecutionStatus.RUNNING
  );
}

@Injectable()
export class AssistantService {
  constructor(
    private readonly turns: ConversationTurnsService,
    private readonly models: AssistantModelService,
    private readonly tools: AssistantToolsService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async sendMessage(
    userId: string,
    conversationId: string,
    dto: SendMessageDto,
    key: unknown,
  ): Promise<SendMessageResponseDto> {
    const result = await this.turns.claimTurn(userId, conversationId, dto, key);
    if (result.state === 'completed') {
      return this.response(
        await this.turns.getTurnHistory(userId, conversationId, result.turnId),
      );
    }

    return this.processClaimedTurn({
      userId,
      conversationId,
      claim: result.claim,
    });
  }

  private async processClaimedTurn(
    context: TurnContext,
  ): Promise<SendMessageResponseDto> {
    try {
      const registry = this.tools.forTurn(context.userId, context.claim.turnId);
      const records = await this.getTurnHistory(context);
      const intent = explicitWriteIntent(records[0].content ?? '');
      await this.resumePendingExecutions(context, records, registry, intent);
      return await this.runModelLoop(context, records, registry, intent);
    } catch (error) {
      // A superseded claim must never overwrite the current owner's turn status.
      await this.turns.failTurn(context.claim).catch(() => undefined);
      throw error;
    }
  }

  private getTurnHistory(
    context: TurnContext,
  ): Promise<ConversationMessageRecord[]> {
    return this.turns.getTurnHistory(
      context.userId,
      context.conversationId,
      context.claim.turnId,
    );
  }

  private async resumePendingExecutions(
    context: TurnContext,
    records: ConversationMessageRecord[],
    registry: Registry,
    intent: Record<WriteToolName, number>,
  ): Promise<void> {
    for (const record of records) {
      const hasUnresolvedExecution = record.toolExecutions.some((trace) =>
        unresolved(trace.status),
      );
      if (hasUnresolvedExecution) {
        await this.executeBatch(context.claim, record, registry, intent);
      }
    }
  }

  private async runModelLoop(
    context: TurnContext,
    initialRecords: ConversationMessageRecord[],
    registry: Registry,
    intent: Record<WriteToolName, number>,
  ): Promise<SendMessageResponseDto> {
    const session = this.models.bindTools(
      [...registry.values()].map((entry) => entry.binding),
    );
    let batches = initialRecords.filter(
      (record) =>
        record.role === MessageRole.ASSISTANT && record.toolCalls !== null,
    ).length;
    const maxBatches = this.config.get('TOOL_MAX_ITERATIONS', {
      infer: true,
    });

    while (true) {
      context.claim = await this.turns.renewTurn(context.claim);
      const modelHistory = await this.turns.getModelHistory(
        context.userId,
        context.conversationId,
        context.claim.turnId,
      );
      const allowTools = batches < maxBatches;
      const answer = await session.invoke(
        [
          new SystemMessage(assistantInstructions()),
          ...reconstructMessages(modelHistory),
        ],
        allowTools,
      );

      if (answer.invalid_tool_calls?.length) {
        throw new BadGatewayException(
          'Assistant returned malformed tool calls',
        );
      }

      const calls = parseCalls(answer.tool_calls ?? []);
      if (!calls.length) {
        if (!answer.text.trim()) {
          throw new BadGatewayException('Assistant returned an empty answer');
        }
        await this.turns.completeTurn(context.claim, answer.text);
        return this.response(await this.getTurnHistory(context));
      }
      if (!allowTools || calls.length > MAX_CALLS_PER_BATCH) {
        throw new BadGatewayException(
          'Assistant exceeded its tool execution limit',
        );
      }

      const records = await this.getTurnHistory(context);
      const prepared = this.prepareCalls(calls, registry, records, intent);
      const batch = await this.turns.appendToolCalls(
        context.claim,
        answer.text || null,
        prepared,
      );
      await this.executeBatch(context.claim, batch, registry, intent);
      batches++;
    }
  }

  private prepareCalls(
    calls: ModelToolCall[],
    registry: Registry,
    records: ConversationMessageRecord[],
    intent: Record<WriteToolName, number>,
  ): PersistedToolCallInput[] {
    const prior = new Map<WriteToolName, Set<string>>([
      ['create_trip', new Set()],
      ['record_expense', new Set()],
    ]);
    for (const trace of records.flatMap((record) => record.toolExecutions)) {
      const entry = registry.get(trace.toolName);
      if (entry?.write && trace.operationKey)
        prior.get(entry.write)!.add(trace.operationKey);
    }
    const prepared = calls.map((call): PersistedToolCallInput => {
      const entry = registry.get(call.name);
      const args = redactJsonObject(call.args);
      let operationKey: string | undefined;
      if (entry?.write && intent[entry.write] && entry.validate(args)) {
        try {
          operationKey = entry.operationKey?.(args);
        } catch {
          /* Domain validation is handled by execution. */
        }
      }
      return { ...call, args, provider: entry?.provider, operationKey };
    });
    for (const [write, used] of prior) {
      const candidates = prepared.filter(
        (call) =>
          call.name === write &&
          call.operationKey &&
          !used.has(call.operationKey),
      );
      const distinct = new Set(candidates.map((call) => call.operationKey));
      if (used.size + distinct.size > intent[write]) {
        for (const call of candidates) delete call.operationKey;
      }
    }
    return prepared;
  }

  private async executeBatch(
    claim: TurnClaim,
    batch: ConversationMessageRecord,
    registry: Registry,
    intent: Record<WriteToolName, number>,
  ): Promise<void> {
    const calls = parseCalls(batch.toolCalls);
    const pending = calls.filter((call) =>
      batch.toolExecutions.some(
        (trace) => trace.toolCallId === call.id && unresolved(trace.status),
      ),
    );
    let reads: Promise<void>[] = [];
    const flushReads = async () => {
      const results = await Promise.allSettled(reads);
      reads = [];
      const rejected = results.find((result) => result.status === 'rejected');
      if (rejected?.status === 'rejected') throw rejected.reason;
    };
    for (const call of pending) {
      const entry = registry.get(call.name);
      if (entry?.write) {
        await flushReads();
        await this.executeOne(claim, batch.id, call, entry, intent);
      } else {
        reads.push(this.executeOne(claim, batch.id, call, entry, intent));
      }
    }
    await flushReads();
  }

  private async executeOne(
    claim: TurnClaim,
    assistantId: string,
    call: ModelToolCall,
    entry: RegisteredTool | undefined,
    intent: Record<WriteToolName, number>,
  ): Promise<void> {
    const start = await this.turns.startToolExecution(
      claim,
      assistantId,
      call.id,
    );
    if (start.state === 'completed') return;
    let result: AssistantToolResult;
    try {
      if (!entry)
        result = failure(
          'UNKNOWN_TOOL',
          'The requested tool is not registered.',
        );
      else if (!entry.validate(call.args))
        result = failure(
          'INVALID_ARGUMENTS',
          'The tool arguments do not match its schema.',
        );
      else if (
        entry.write &&
        (!intent[entry.write] || !start.execution.operationKey)
      ) {
        result = failure(
          'WRITE_NOT_AUTHORIZED',
          'An explicit traveler request is required for this write.',
        );
      } else if (
        entry.write &&
        entry.operationKey?.(call.args) !== start.execution.operationKey
      ) {
        result = failure(
          'WRITE_NOT_AUTHORIZED',
          'The write arguments do not match the authorized operation.',
        );
      } else {
        result = await entry.invoke(call.args);
      }
    } catch (error) {
      result = toolFailure(error);
    }
    await this.turns.finishToolExecution(claim, assistantId, call.id, {
      result,
      summary: result.ok
        ? {
            ok: true,
            sourceCount: result.sources.length,
            providers: [
              ...new Set(result.sources.map((source) => source.provider)),
            ],
          }
        : { ok: false, errorCode: result.error.code },
      errorCode: result.ok ? undefined : result.error.code,
      provider: result.ok ? result.sources[0]?.provider : undefined,
    });
  }

  private response(
    records: ConversationMessageRecord[],
  ): SendMessageResponseDto {
    const user = records.find((record) => record.role === MessageRole.USER);
    const final = [...records]
      .reverse()
      .find(
        (record) =>
          record.role === MessageRole.ASSISTANT && record.toolCalls === null,
      );
    if (!user || !final?.content)
      throw new BadGatewayException(
        'Completed conversation response is unavailable',
      );
    const sources = new Map<
      string,
      SendMessageResponseDto['sources'][number]
    >();
    for (const record of records) {
      if (record.role !== MessageRole.TOOL || !record.content) continue;
      const result = toolResultSchema.safeParse(JSON.parse(record.content));
      if (result.success && result.data.ok) {
        for (const source of result.data.sources)
          sources.set(JSON.stringify(source), source);
      }
    }
    return {
      conversationId: user.conversationId,
      turnId: user.turnId,
      userMessageId: user.id,
      assistantMessageId: final.id,
      reply: final.content,
      sources: [...sources.values()],
      toolTrace: records.flatMap((record) =>
        parseCalls(record.toolCalls ?? []).flatMap((call) => {
          const trace = record.toolExecutions.find(
            (item) => item.toolCallId === call.id,
          );
          return trace ? [toToolTrace(trace)] : [];
        }),
      ),
    };
  }
}
