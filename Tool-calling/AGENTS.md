# NestJS + Prisma REST API Guidelines

## Planning & Approvals
- Execute small, single-module edits directly without asking for confirmation.
- Before modifying `prisma/schema.prisma`, changing authentication guards, or altering existing REST route contracts, output a brief bulleted plan and wait for confirmation.

## Verification & Workflow Commands
Before concluding any task, run these checks in order to verify your changes:
1. **Generate Prisma Client (if `schema.prisma` changed):** `npx prisma generate`
2. **Type-check & Build:** `npm run build`
3. **Lint & Format:** `npm run lint`
4. **Unit Tests:** `npm run test`
5. **E2E Tests (when modifying endpoints/DTOs):** `npm run test:e2e`

## Project & Module Architecture
- Organize code strictly by **domain/feature modules** under `src/<feature>/` containing:
  - `dto/` (`create-<feature>.dto.ts`, `update-<feature>.dto.ts`, `query-<feature>.dto.ts`, `<feature>-response.dto.ts`)
  - `<feature>.controller.ts`
  - `<feature>.service.ts`
  - `<feature>.module.ts`
  - `<feature>.service.spec.ts`
- Keep `PrismaModule` global (`@Global()`) or explicitly imported into feature modules that access the database.
- Avoid circular module dependencies; extract shared domain logic into dedicated services or use `@nestjs/event-emitter`.

## REST Controllers, DTOs & Validation
- Keep controllers thin: handle routing, HTTP status codes (`@HttpCode`), guards, and Swagger decorators only. Delegate all business logic to `@Injectable()` services.
- Validate all incoming `body`, `query`, and `param` inputs using `class-validator` and `class-transformer` DTOs. Never accept raw `any` or untyped payloads.
- Assume global `ValidationPipe` is configured with `{ whitelist: true, forbidNonWhitelisted: true, transform: true }`.
- Use standard RESTful HTTP verbs and plural resource paths (e.g., `GET /users`, `POST /users`, `PATCH /users/:id`, `DELETE /users/:id`).
- Use built-in NestJS HTTP exceptions (`NotFoundException`, `ConflictException`, `BadRequestException`, `ForbiddenException`) rather than throwing generic `Error` objects.

## Swagger / OpenAPI Documentation
- Decorate every controller with `@ApiTags('<feature>')`.
- Document every route handler with `@ApiOperation({ summary: '...' })` and explicit response decorators (`@ApiOkResponse`, `@ApiCreatedResponse`, `@ApiNotFoundResponse`, `@ApiBadRequestResponse`).
- Decorate every DTO property with `@ApiProperty()` or `@ApiPropertyOptional()` including `example` and `description` fields.
- Add `@ApiBearerAuth()` to all controllers or routes protected by JWT authentication.

## Authentication & Authorization (JWT + RBAC)
- Protect routes explicitly with `@UseGuards(JwtAuthGuard, RolesGuard)` unless marked `@Public()`.
- Extract the authenticated user via a custom `@CurrentUser()` parameter decorator rather than reading `req.user` directly in controllers.
- Enforce role-based access control using a `@Roles(Role.ADMIN)` metadata decorator paired with `RolesGuard`.
- Hash all passwords with `bcrypt` or `argon2` inside the service layer before passing data to Prisma; never store or return plain-text passwords.

## Prisma & Database Rules
- Always inject `PrismaService` via constructor dependency injection; never instantiate `new PrismaClient()` inside feature services.
- Never return raw Prisma models directly from controllers if they contain sensitive fields (e.g., `passwordHash`, `refreshToken`). Strip sensitive fields via Prisma `select` or map responses to dedicated Response DTOs.
- Prevent N+1 queries by using Prisma's `include` or `select` instead of querying inside loops.
- Wrap multi-step writes that must succeed or fail together in `this.prisma.$transaction(...)`.
- Rely on the global `PrismaClientExceptionFilter` for standard Prisma errors (`P2002` -> 409 Conflict, `P2025` -> 404 Not Found, `P2003` -> 400 Bad Request) instead of repeating `try/catch` blocks in every service, unless custom domain handling is needed.

## Configuration & Security
- Read environment variables exclusively through `ConfigService` (`@nestjs/config`), never `process.env` directly inside services or controllers.
- Never expose internal database stack traces or raw Prisma error messages in HTTP responses.

## Testing Standards
- Write unit tests (`*.spec.ts`) using `@nestjs/testing` (`Test.createTestingModule()`).
- Mock `PrismaService` methods in unit tests so unit tests never hit a live database.
- Add or update Supertest E2E tests (`test/*.e2e-spec.ts`) when adding new REST routes, guards, or validation rules.
