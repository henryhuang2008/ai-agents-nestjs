import { Test, TestingModule } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { Prisma, Role } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { UserResponseDto } from './dto/user-response.dto';
import { UsersService } from './users.service';

describe('UsersService', () => {
  const user: UserResponseDto = {
    id: '8a05e466-e695-4ca6-afb2-48c47e045fdb',
    email: 'traveler@example.com',
    role: Role.USER,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const findUnique =
    jest.fn<
      (args: Prisma.UserFindUniqueArgs) => Promise<UserResponseDto | null>
    >();
  let moduleRef: TestingModule;
  let service: UsersService;

  beforeEach(async () => {
    findUnique.mockReset().mockResolvedValue(user);
    moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: { user: { findUnique } } },
      ],
    }).compile();
    service = moduleRef.get(UsersService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('selects only safe profile fields for the requested user ID', async () => {
    await expect(service.findProfileById(user.id)).resolves.toEqual(user);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: user.id },
      select: {
        id: true,
        email: true,
        role: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  });

  it('returns null for a user who no longer exists', async () => {
    findUnique.mockResolvedValue(null);
    await expect(service.findProfileById(user.id)).resolves.toBeNull();
  });
});
