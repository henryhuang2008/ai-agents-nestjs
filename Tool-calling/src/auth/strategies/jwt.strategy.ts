import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { z } from 'zod';
import { Environment } from '../../config/environment';
import { UsersService } from '../../users/users.service';
import { JWT_AUDIENCE, JWT_ISSUER } from '../jwt.constants';

const payloadSchema = z.object({ sub: z.uuid() });

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService<Environment, true>,
    private readonly usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: config.get('JWT_SECRET', { infer: true }),
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      ignoreExpiration: false,
    });
  }

  async validate(payload: unknown) {
    const result = payloadSchema.safeParse(payload);
    if (!result.success) throw new UnauthorizedException();

    const user = await this.usersService.findProfileById(result.data.sub);
    if (!user) throw new UnauthorizedException();

    return user;
  }
}
