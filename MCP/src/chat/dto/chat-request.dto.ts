import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

export class ChatRequestDto {
  @ApiProperty({
    example: 'What public holidays does Japan have in 2027?',
    description: 'Question for the public API agent',
  })
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: 'message must contain non-whitespace characters' })
  @MaxLength(4000)
  message!: string;
}
