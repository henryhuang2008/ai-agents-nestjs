import { ApiProperty } from '@nestjs/swagger';
import {
  MessageRole,
  ToolExecutionStatus,
  TurnStatus,
} from '../../generated/prisma/client';

export class ToolCallResponseDto {
  @ApiProperty({
    description: 'Model-generated tool call ID',
    example: 'call_weather_1',
  })
  id!: string;

  @ApiProperty({
    description: 'Registered tool name',
    example: 'get_weather_forecast',
  })
  name!: string;
}

export class ToolExecutionResponseDto {
  @ApiProperty({
    description: 'Execution UUID',
    example: '12db95f7-1b36-4bc1-aeab-a07931d33fd1',
    format: 'uuid',
  })
  id!: string;

  @ApiProperty({
    description: 'Correlated model tool call ID',
    example: 'call_weather_1',
  })
  toolCallId!: string;

  @ApiProperty({
    description: 'Registered tool name',
    example: 'get_weather_forecast',
  })
  toolName!: string;

  @ApiProperty({
    description: 'Provider when applicable',
    type: String,
    nullable: true,
    example: 'Open-Meteo',
  })
  provider!: string | null;

  @ApiProperty({
    description: 'Execution status',
    enum: ToolExecutionStatus,
    example: ToolExecutionStatus.SUCCEEDED,
  })
  status!: ToolExecutionStatus;

  @ApiProperty({
    description: 'Execution duration in milliseconds',
    type: Number,
    nullable: true,
    example: 350,
  })
  durationMs!: number | null;

  @ApiProperty({
    description: 'Safe error code for a failed call',
    type: String,
    nullable: true,
    example: null,
  })
  errorCode!: string | null;
}

export class MessageHistoryResponseDto {
  @ApiProperty({
    description: 'Message UUID',
    example: '7a05e466-e695-4ca6-afb2-48c47e045fdb',
    format: 'uuid',
  })
  id!: string;

  @ApiProperty({
    description: 'Conversation UUID',
    example: '8a05e466-e695-4ca6-afb2-48c47e045fdb',
    format: 'uuid',
  })
  conversationId!: string;

  @ApiProperty({
    description: 'Monotonically increasing conversation sequence',
    example: 1,
  })
  sequence!: number;

  @ApiProperty({
    description: 'User turn UUID shared by the messages in the turn',
    example: '48d0289f-2f88-47f8-930d-d69e04727c1a',
    format: 'uuid',
  })
  turnId!: string;

  @ApiProperty({
    description: 'Message role',
    enum: MessageRole,
    example: MessageRole.USER,
  })
  role!: MessageRole;

  @ApiProperty({
    description:
      'User or assistant content, with recognizable credentials redacted',
    type: String,
    nullable: true,
    example: 'What is the weather in Tokyo?',
  })
  content!: string | null;

  @ApiProperty({
    description: 'Assistant tool calls without raw arguments',
    type: [ToolCallResponseDto],
    example: [],
  })
  toolCalls!: ToolCallResponseDto[];

  @ApiProperty({
    description: 'Matched tool call ID for a tool response',
    type: String,
    nullable: true,
    example: null,
  })
  toolCallId!: string | null;

  @ApiProperty({
    description: 'Processing status of a user message',
    enum: TurnStatus,
    nullable: true,
    example: TurnStatus.COMPLETED,
  })
  turnStatus!: TurnStatus | null;

  @ApiProperty({
    description: 'Safe tool execution summaries',
    type: [ToolExecutionResponseDto],
    example: [],
  })
  toolExecutions!: ToolExecutionResponseDto[];

  @ApiProperty({
    description: 'Message creation timestamp',
    example: '2026-12-19T12:00:00.000Z',
    type: String,
    format: 'date-time',
  })
  createdAt!: Date;

  @ApiProperty({
    description: 'Message update timestamp',
    example: '2026-12-19T12:00:00.000Z',
    type: String,
    format: 'date-time',
  })
  updatedAt!: Date;
}

export class MessageHistoryPageDto {
  @ApiProperty({
    description: 'Messages in conversation sequence order',
    type: [MessageHistoryResponseDto],
    example: [],
  })
  items!: MessageHistoryResponseDto[];

  @ApiProperty({
    description: 'Next page cursor or null',
    type: String,
    nullable: true,
    example: null,
  })
  nextCursor!: string | null;
}
