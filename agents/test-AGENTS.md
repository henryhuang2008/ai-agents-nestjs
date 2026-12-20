# NestJS Testing & Mocking Guidelines

## General Rules
- Keep unit tests (`src/**/*.spec.ts`) fast and isolated—never connect to a real database, Redis instance, or external HTTP API.
- Keep E2E tests (`test/**/*.e2e-spec.ts`) focused on HTTP routing, `ValidationPipe` behavior, auth guards, and Prisma integration.

## Unit Testing & Prisma Mocking (`*.spec.ts`)
- Build modules using `Test.createTestingModule({ providers: [...] })`.
- Mock `PrismaService` methods explicitly rather than instantiating `PrismaClient`:
  ```typescript
  const mockPrismaService = {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    $transaction: jest.fn((cb) => cb(mockPrismaService)),
  };
  ```
- Clear all mocks in `beforeEach(() => jest.clearAllMocks())` so test assertions do not leak across test cases.
- Test both happy paths and error paths (e.g., verifying `NotFoundException` or `ConflictException` is thrown when expected).

## E2E Testing with Supertest (`*.e2e-spec.ts`)
- Apply the exact same global pipes and filters in `beforeAll` that `src/main.ts` uses (`ValidationPipe` with `{ whitelist: true, forbidNonWhitelisted: true, transform: true }` and `PrismaClientExceptionFilter`).
- Always close the Nest application in `afterAll(async () => { await app.close(); })` to prevent open handle leaks.
- Isolate database state between E2E tests by truncating test tables or running against a dedicated `.env.test` database URL (`DATABASE_URL`).
- Test authentication and RBAC explicitly:
  - `401 Unauthorized` when omitting or sending an invalid Bearer token.
  - `403 Forbidden` when a `USER` token calls an `@Roles(Role.ADMIN)` endpoint.
  - `400 Bad Request` when sending invalid or non-whitelisted DTO properties.
