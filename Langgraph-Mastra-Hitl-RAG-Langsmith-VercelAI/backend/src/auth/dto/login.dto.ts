import { ApiProperty } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { IsEmail, IsString, MinLength } from "class-validator";

export class LoginDto {
  @ApiProperty({ example: "analyst@example.local", description: "Account email" })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: "your-local-password", description: "Account password" })
  @IsString()
  @MinLength(1)
  password!: string;
}

class LoginUserDto {
  @ApiProperty({ example: "a24a929b-fde0-4bce-bcf8-cbb0d5daa0f0", description: "User ID" })
  id!: string;

  @ApiProperty({ example: "analyst@example.local", description: "Account email" })
  email!: string;

  @ApiProperty({ enum: Role, example: Role.ANALYST, description: "Application role" })
  role!: Role;
}

export class LoginResponseDto {
  @ApiProperty({ example: "eyJhbGciOi...", description: "JWT access token" })
  accessToken!: string;

  @ApiProperty({ type: LoginUserDto, description: "Authenticated user" })
  user!: LoginUserDto;
}
