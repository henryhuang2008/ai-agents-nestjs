import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsByteLength, IsEmail, IsString, MaxLength } from 'class-validator';

export class LoginAuthDto {
  @ApiProperty({
    example: 'traveler@example.com',
    description: 'Account email',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({
    example: 'a-secure-demo-password',
    description: 'Account password, up to 72 UTF-8 bytes',
    format: 'password',
    writeOnly: true,
  })
  @IsString()
  @IsByteLength(1, 72)
  password!: string;
}
