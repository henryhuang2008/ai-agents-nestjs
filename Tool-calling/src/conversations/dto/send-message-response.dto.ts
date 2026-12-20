import { ApiProperty } from '@nestjs/swagger';
import { SourceMetadata } from '../../public-api/public-api.contracts';
import { ToolExecutionResponseDto } from './message-history-response.dto';

export class MessageSourceDto implements SourceMetadata {
  @ApiProperty({ description: 'Source provider', example: 'Open-Meteo' })
  provider!: SourceMetadata['provider'];

  @ApiProperty({
    description: 'Source request URL when applicable',
    type: String,
    nullable: true,
    example: 'https://api.open-meteo.com/v1/forecast',
  })
  url!: string | null;

  @ApiProperty({
    description: 'UTC source retrieval timestamp',
    format: 'date-time',
    example: '2026-12-19T12:00:00.000Z',
  })
  retrievedAt!: string;
}

export class SendMessageResponseDto {
  @ApiProperty({
    description: 'Conversation UUID',
    example: '8a05e466-e695-4ca6-afb2-48c47e045fdb',
    format: 'uuid',
  })
  conversationId!: string;

  @ApiProperty({
    description: 'Completed turn UUID',
    example: '48d0289f-2f88-47f8-930d-d69e04727c1a',
    format: 'uuid',
  })
  turnId!: string;

  @ApiProperty({
    description: 'Persisted user message UUID',
    example: '7a05e466-e695-4ca6-afb2-48c47e045fdb',
    format: 'uuid',
  })
  userMessageId!: string;

  @ApiProperty({
    description: 'Persisted final assistant message UUID',
    example: '12db95f7-1b36-4bc1-aeab-a07931d33fd1',
    format: 'uuid',
  })
  assistantMessageId!: string;

  @ApiProperty({
    description: 'Final assistant answer',
    example: 'The forecast is partly cloudy.',
  })
  reply!: string;

  @ApiProperty({
    description: 'Sources used for the answer',
    type: [MessageSourceDto],
    example: [],
  })
  sources!: MessageSourceDto[];

  @ApiProperty({
    description: 'Safe tool execution trace summaries for the turn',
    type: [ToolExecutionResponseDto],
    example: [],
  })
  toolTrace!: ToolExecutionResponseDto[];
}
