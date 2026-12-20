import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { AuthResponseDto } from './dto/auth-response.dto';
import { LoginAuthDto } from './dto/login-auth.dto';
import { RegisterAuthDto } from './dto/register-auth.dto';

const BCRYPT_ROUNDS = 12;
// Synthetic hash for equivalent password verification work on unknown accounts.
const UNKNOWN_ACCOUNT_HASH =
  '$2b$12$lPjfE2xfEg2mqJHGCaDu4eJrSBLJRP8OEEZK2MVjWXb7Ek1JAGp26';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: RegisterAuthDto) {
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    return this.usersService.create(dto.email, passwordHash);
  }

  async login(dto: LoginAuthDto): Promise<AuthResponseDto> {
    const user = await this.usersService.findCredentialsByEmail(dto.email);
    const passwordMatches = await bcrypt.compare(
      dto.password,
      user?.passwordHash ?? UNKNOWN_ACCOUNT_HASH,
    );

    if (!user || !passwordMatches) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const accessToken = await this.jwtService.signAsync({ sub: user.id });
    return { accessToken, tokenType: 'Bearer' };
  }
}
