# NestJS + Prisma REST API Guidelines

## Planning & Approvals
- Execute small, single-module edits directly without asking for confirmation.
- Before modifying `prisma/schema.prisma`, changing authentication guards, or altering existing REST route contracts, output a brief bulleted plan and wait for confirmation.

## Verification & Workflow Commands
- Choose checks appropriate to the change, starting with the smallest relevant unit tests (`npm run test -- <test-file>`). Run `npm run build` and `npm run lint` for code changes; expand testing when the scope or results require it.
- If `schema.prisma` changes, run `npx prisma generate` before checks that require the generated client.
- Run relevant E2E tests for changes to endpoints, DTOs, guards, or database behavior. The full suite is `npm run test:e2e`.
- Database-backed E2E tests require a migrated local `travel_companion_test` database and `TEST_DATABASE_URL`; see `docs/local-development.md` for setup. These tests are skipped if the variable is unset, so report skipped tests or other verification blockers explicitly.
- Documentation-only changes do not require build or test runs unless documentation tests exist.

## Project & Module Architecture
- Use NestJS framework version 12.3.0 or later. Keep core framework packages compatible and check the installed versions before relying on version-specific APIs.
- Prefer NestJS `NodeAdapter` (`@nestjs/platform-node`) as the HTTP adapter. The current application uses NodeAdapter; migrate adapters only as part of an intended change, after checking compatibility and testing routes, guards, Swagger, and E2E behavior.
- Organize feature code under `src/<feature>/`. Add files as needed, for example:
  - `dto/` (`create-<feature>.dto.ts`, `update-<feature>.dto.ts`, `query-<feature>.dto.ts`, `<feature>-response.dto.ts`)
  - `<feature>.controller.ts`
  - `<feature>.service.ts`
  - `<feature>.module.ts`
  - `<feature>.service.spec.ts`
- Keep `PrismaModule` global (`@Global()`) or explicitly imported into feature modules that access the database.
- Avoid circular module dependencies; extract shared domain logic into dedicated services or use `@nestjs/event-emitter`.
- Keep functions focused on one responsibility; extract meaningful helpers when it improves readability, without enforcing an arbitrary line limit.
- Use clear, descriptive names and prefer early returns when they reduce nesting and improve readability.
- Prefer `readonly` and immutable data when practical.

## REST Controllers, DTOs & Validation
- Keep controllers thin: handle routing, HTTP status codes (`@HttpCode`), guards, and Swagger decorators only. Delegate all business logic to `@Injectable()` services.
- Validate all incoming `body`, `query`, and `param` inputs using `class-validator` and `class-transformer` DTOs. Never accept raw `any` or untyped payloads.
- Assume global `ValidationPipe` is configured with `{ whitelist: true, forbidNonWhitelisted: true, transform: true }`.
- Use standard RESTful HTTP verbs and plural resource paths (e.g., `GET /users`, `POST /users`, `PATCH /users/:id`, `DELETE /users/:id`).
- Use built-in NestJS HTTP exceptions (`NotFoundException`, `ConflictException`, `BadRequestException`, `ForbiddenException`) for expected HTTP errors. Ordinary `Error` is appropriate for non-HTTP failures such as invalid startup configuration.

## Swagger / OpenAPI Documentation
- Decorate every controller with `@ApiTags('<feature>')`.
- Document every route handler with `@ApiOperation({ summary: '...' })` and explicit response decorators (`@ApiOkResponse`, `@ApiCreatedResponse`, `@ApiNotFoundResponse`, `@ApiBadRequestResponse`).
- Decorate every DTO property with `@ApiProperty()` or `@ApiPropertyOptional()` including `example` and `description` fields.
- Add `@ApiBearerAuth()` to all controllers or routes protected by JWT authentication.

## Authentication & Authorization (JWT + RBAC)
- Protect non-public routes explicitly with `@UseGuards(JwtAuthGuard, RolesGuard)`. Mark intentionally public routes with `@Public()`; it is metadata, not a guard or automatic protection for other routes.
- Extract the authenticated user via a custom `@CurrentUser()` parameter decorator rather than reading `req.user` directly in controllers.
- For role-restricted routes, pair `@Roles(...)` with `RolesGuard`; use `@Roles(Role.ADMIN)` only for admin-only routes.
- Preserve user ownership checks for trips, expenses, and conversations; authentication alone does not establish ownership.
- Hash all passwords with `bcrypt` or `argon2` inside the service layer before passing data to Prisma; never store or return plain-text passwords.

## Prisma & Database Rules
- Always inject `PrismaService` via constructor dependency injection; never instantiate `new PrismaClient()` inside feature services.
- Never return raw Prisma models directly from controllers if they contain sensitive fields (e.g., `passwordHash`, `refreshToken`). Strip sensitive fields via Prisma `select` or map responses to dedicated Response DTOs.
- Avoid N+1 queries by fetching relations together or batching queries where appropriate; `include` or `select` alone does not guarantee this.
- Wrap multi-step writes that must succeed or fail together in `this.prisma.$transaction(...)`.
- Preserve existing idempotency-key, retry, and conflict behavior when changing trips, expenses, or conversation operations.
- Rely on the global `PrismaClientExceptionFilter` for standard Prisma errors (`P2002` -> 409 Conflict, `P2025` -> 404 Not Found, `P2003` -> 400 Bad Request) instead of repeating `try/catch` blocks in every service, unless custom domain handling is needed.

## Configuration & Security
- Read environment variables exclusively through `ConfigService` (`@nestjs/config`), never `process.env` directly inside services or controllers.
- Configure browser CORS through the validated `CORS_ORIGINS` allowlist in `src/app.setup.ts`. Use exact HTTP or HTTPS origins and keep the list empty when the API has no cross-origin browser clients. Keep cookie credentials disabled for the bearer-token API.
- When changing CORS, verify allowed and unlisted origins and browser preflight behavior with `NodeAdapter`.
- Never expose internal database stack traces or raw Prisma error messages in HTTP responses.
- Catch errors only to handle them appropriately or add useful context; do not silently swallow failures.

## Testing Standards
- Write unit tests (`*.spec.ts`) with Jest; use `@nestjs/testing` (`Test.createTestingModule()`) when NestJS dependency injection is needed.
- Mock `PrismaService` methods in unit tests so unit tests never hit a live database.
- Add focused tests for meaningful behavior and relevant edge cases.
- Add or update Supertest E2E tests (`test/*.e2e-spec.ts`) when adding new REST routes, guards, or validation rules.
