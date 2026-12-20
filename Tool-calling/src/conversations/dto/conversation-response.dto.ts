import { ApiProperty } from '@nestjs/swagger';

export class ConversationResponseDto {
  @ApiProperty({
    description: 'Owned conversation UUID',
    example: '8a05e466-e695-4ca6-afb2-48c47e045fdb',
    format: 'uuid',
  })
  id!: string;

  @ApiProperty({
    description: 'Conversation creation timestamp',
    example: '2026-12-19T12:00:00.000Z',
    type: String,
    format: 'date-time',
  })
  createdAt!: Date;

  @ApiProperty({
    description: 'Last conversation activity timestamp',
    example: '2026-12-19T12:00:00.000Z',
    type: String,
    format: 'date-time',
  })
  updatedAt!: Date;
}
