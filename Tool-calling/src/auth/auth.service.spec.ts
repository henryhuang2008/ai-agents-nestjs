import { Test, TestingModule } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { UnauthorizedException } from '@nestjs/common';
import { jest } from '@jest/globals';
import * as bcrypt from 'bcrypt';
import { Prisma, Role } from '@generated-prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  const password = 'test-account-password';
  const user = {
    id: '8a05e466-e695-4ca6-afb2-48c47e045fdb',
    email: 'traveler@example.com',
    role: Role.USER,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const create =
    jest.fn<(args: Prisma.UserCreateArgs) => Promise<typeof user>>();
  const findUnique =
    jest.fn<
      (
        args: Prisma.UserFindUniqueArgs,
      ) => Promise<{ id: string; passwordHash: string } | null>
    >();
  let moduleRef: TestingModule;
  let service: AuthService;
  let jwt: JwtService;

  beforeEach(async () => {
    create.mockReset().mockResolvedValue(user);
    findUnique.mockReset().mockResolvedValue(null);
    moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: 'test-jwt-secret-at-least-32-characters',
        }),
      ],
      providers: [
        AuthService,
        UsersService,
        { provide: PrismaService, useValue: { user: { create, findUnique } } },
      ],
    }).compile();
    service = moduleRef.get(AuthService);
    jwt = moduleRef.get(JwtService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('stores a bcrypt hash, normalizes email and returns only the safe profile', async () => {
    const result = await service.register({
      email: ' Traveler@EXAMPLE.COM ',
      password,
    });

    const { data, select } = create.mock.calls[0][0];
    expect(data.email).toBe(user.email);
    expect(data.passwordHash).not.toBe(password);
    expect(await bcrypt.compare(password, data.passwordHash)).toBe(true);
    expect(select).not.toHaveProperty('passwordHash');
    expect(data).not.toHaveProperty('role');
    expect(result).toEqual(user);
    expect(result).not.toHaveProperty('passwordHash');
  });

  it('propagates the duplicate email error for the Prisma exception filter', async () => {
    create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('unique email', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
    );
    await expect(
      service.register({ email: user.email, password }),
    ).rejects.toMatchObject({
      code: 'P2002',
    });
  });

  it('issues a JWT for valid credentials', async () => {
    findUnique.mockResolvedValue({
      id: user.id,
      passwordHash: await bcrypt.hash(password, 4),
    });
    const result = await service.login({ email: user.email, password });

    expect(result.tokenType).toBe('Bearer');
    expect(jwt.verify<{ sub: string }>(result.accessToken).sub).toBe(user.id);
    expect(findUnique).toHaveBeenCalledWith({
      where: { email: user.email },
      select: { id: true, passwordHash: true },
    });
  });

  it('rejects a wrong password', async () => {
    findUnique.mockResolvedValue({
      id: user.id,
      passwordHash: await bcrypt.hash(password, 4),
    });
    await expect(
      service.login({ email: user.email, password: 'wrong-password' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects an unknown email with the same generic credential error', async () => {
    await expect(
      service.login({ email: 'unknown@example.com', password }),
    ).rejects.toThrow('Invalid email or password');
  });
});
