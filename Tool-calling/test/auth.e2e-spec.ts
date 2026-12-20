import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { NodeAdapter } from '@nestjs/platform-node';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/app.setup';
import { Roles } from '../src/auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { Prisma, Role, User } from '@generated-prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';

@Controller('test/admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
class AdminProbeController {
  @Get()
  check() {
    return { allowed: true };
  }
}

describe('Authentication (e2e)', () => {
  jest.setTimeout(30000);

  let app: INestApplication;
  let jwt: JwtService;
  const records = new Map<string, User>();
  const password = 'secure-auth-test-password';

  function project(user: User, select?: Prisma.UserSelect | null) {
    if (!select) return user;
    return Object.fromEntries(
      Object.entries(user).filter(([key]) => select[key as keyof User]),
    );
  }

  const prisma = {
    user: {
      create: ({ data, select }: Prisma.UserCreateArgs) => {
        if ([...records.values()].some((user) => user.email === data.email)) {
          return Promise.reject(
            new Prisma.PrismaClientKnownRequestError('duplicate email', {
              code: 'P2002',
              clientVersion: '7.10.1',
            }),
          );
        }
        const user: User = {
          id: randomUUID(),
          email: data.email,
          passwordHash: data.passwordHash,
          role: Role.USER,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        records.set(user.id, user);
        return Promise.resolve(project(user, select));
      },
      findUnique: ({ where, select }: Prisma.UserFindUniqueArgs) => {
        const user = where.id
          ? records.get(where.id)
          : [...records.values()].find((item) => item.email === where.email);
        return Promise.resolve(user ? project(user, select) : null);
      },
    },
  };

  function client() {
    return request(app.getHttpServer() as Parameters<typeof request>[0]);
  }

  async function register(email: string) {
    const response = await client()
      .post('/auth/register')
      .send({ email, password })
      .expect(201);
    return response.body as Pick<User, 'id' | 'email' | 'role'>;
  }

  async function login(email: string) {
    const response = await client()
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    const body = response.body as { accessToken: string; tokenType: string };
    expect(body.tokenType).toBe('Bearer');
    expect(typeof body.accessToken).toBe('string');
    return body.accessToken;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [AdminProbeController],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();

    app = moduleRef.createNestApplication(new NodeAdapter());
    configureApplication(app);
    await app.init();
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('registers a normalized USER and never exposes the stored hash', async () => {
    const user = await register(' Traveler@EXAMPLE.COM ');
    expect(user).toMatchObject({
      email: 'traveler@example.com',
      role: Role.USER,
    });
    expect(user).not.toHaveProperty('passwordHash');
    const stored = records.get(user.id);
    expect(stored?.passwordHash).not.toBe(password);
    expect(await bcrypt.compare(password, stored!.passwordHash)).toBe(true);
  });

  it('rejects invalid input, oversized bcrypt input and a supplied role', async () => {
    await client()
      .post('/auth/register')
      .send({ email: 'invalid', password })
      .expect(400);
    await client()
      .post('/auth/register')
      .send({ email: 'long@example.com', password: '😀'.repeat(19) })
      .expect(400);
    await client()
      .post('/auth/register')
      .send({ email: 'admin@example.com', password, role: Role.ADMIN })
      .expect(400);
    await client()
      .post('/auth/login')
      .send({ email: 'invalid', password })
      .expect(400);
  });

  it('returns conflict on duplicate normalized email', async () => {
    await register('duplicate@example.com');
    await client()
      .post('/auth/register')
      .send({ email: ' DUPLICATE@EXAMPLE.COM ', password })
      .expect(409);
  });

  it('authenticates and returns each token holder’s own profile', async () => {
    const first = await register('first@example.com');
    const second = await register('second@example.com');
    const firstToken = await login(first.email);
    const secondToken = await login(second.email);

    const profile = await client()
      .get('/users/me')
      .query({ userId: second.id })
      .set('Authorization', `Bearer ${firstToken}`)
      .expect(200);
    expect(profile.body).toMatchObject({
      id: first.id,
      email: first.email,
      role: Role.USER,
    });
    expect(profile.body).not.toHaveProperty('passwordHash');
    const otherProfile = await client()
      .get('/users/me')
      .set('Authorization', `Bearer ${secondToken}`)
      .expect(200);
    expect(otherProfile.body).toMatchObject({ id: second.id });
  });

  it('rejects wrong and unknown credentials with the same message', async () => {
    await register('wrong@example.com');
    const wrong = await client()
      .post('/auth/login')
      .send({ email: 'wrong@example.com', password: 'wrong-password' })
      .expect(401);
    const unknown = await client()
      .post('/auth/login')
      .send({ email: 'missing@example.com', password })
      .expect(401);
    expect(wrong.body).toMatchObject({ message: 'Invalid email or password' });
    expect(unknown.body).toEqual(wrong.body);
  });

  it('rejects missing, malformed, expired and deleted-user tokens', async () => {
    await client().get('/users/me').expect(401);
    await client()
      .get('/users/me')
      .set('Authorization', 'Bearer invalid')
      .expect(401);
    const user = await register('deleted@example.com');
    const token = await login(user.email);
    const expired = await jwt.signAsync({ sub: user.id }, { expiresIn: -1 });
    await client()
      .get('/users/me')
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);
    records.delete(user.id);
    await client()
      .get('/users/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('uses the current database role for role-restricted access', async () => {
    const user = await register('role@example.com');
    const token = await login(user.email);
    await client()
      .get('/test/admin')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    const stored = records.get(user.id);
    if (!stored) throw new Error('Missing test fixture');
    stored.role = Role.ADMIN;
    await client()
      .get('/test/admin')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });
});
