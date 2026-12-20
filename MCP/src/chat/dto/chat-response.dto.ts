import { ApiProperty } from '@nestjs/swagger';

export class SourceDto {
  @ApiProperty({
    example: 'Nager.Date',
    description: 'Public API data provider',
  })
  provider!: string;

  @ApiProperty({
    example: 'https://date.nager.at/api/v3/PublicHolidays/2027/JP',
    description: 'Source endpoint',
  })
  url!: string;
}

export class ChatResponseDto {
  @ApiProperty({
    example: 'Japan has New Year’s Day on January 1.',
    description: 'Final answer from the agent',
  })
  answer!: string;

  @ApiProperty({
    type: [SourceDto],
    description: 'Sources returned by successful MCP tools',
    example: [
      {
        provider: 'Nager.Date',
        url: 'https://date.nager.at/api/v3/PublicHolidays/2027/JP',
      },
    ],
  })
  sources!: SourceDto[];
}
