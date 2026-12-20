import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class TripIdParamDto {
  @ApiProperty({
    description: 'Trip UUID',
    example: '8a05e466-e695-4ca6-afb2-48c47e045fdb',
    format: 'uuid',
  })
  @IsUUID('4')
  id!: string;
}
