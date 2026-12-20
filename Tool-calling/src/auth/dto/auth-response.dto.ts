import { ApiProperty } from '@nestjs/swagger';

export class AuthResponseDto {
  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiJ9.example.signature',
    description: 'Signed JWT access token',
  })
  accessToken!: string;

  @ApiProperty({ example: 'Bearer', description: 'Authorization token type' })
  tokenType!: 'Bearer';
}
