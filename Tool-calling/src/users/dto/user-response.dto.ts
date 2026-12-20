import { ApiProperty } from '@nestjs/swagger';
import { Role } from '../../generated/prisma/client';

export class UserResponseDto {
  @ApiProperty({
    example: '8a05e466-e695-4ca6-afb2-48c47e045fdb',
    description: 'User UUID',
    format: 'uuid',
  })
  id!: string;

  @ApiProperty({
    example: 'traveler@example.com',
    description: 'Normalized account email',
  })
  email!: string;

  @ApiProperty({
    example: Role.USER,
    description: 'Current account role',
    enum: Role,
  })
  role!: Role;

  @ApiProperty({
    example: '2026-12-19T12:00:00.000Z',
    description: 'Account creation timestamp',
    type: String,
    format: 'date-time',
  })
  createdAt!: Date;

  @ApiProperty({
    example: '2026-12-19T12:00:00.000Z',
    description: 'Account last update timestamp',
    type: String,
    format: 'date-time',
  })
  updatedAt!: Date;
}
