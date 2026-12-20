# Stage 3 — Authentication and authorization design

**Status:** Authentication and guard design approved and implemented on 2026-12-19 under [AGENTS.md](../AGENTS.md).

## Routes and contracts

| Method and route | Access | Successful response |
|---|---|---|
| `POST /auth/register` | Public | `201` with user ID, normalized email, role, creation and update dates. |
| `POST /auth/login` | Public | `200` with `accessToken` and `tokenType: Bearer`. |
| `GET /users/me` | JWT | `200` with the authenticated user's safe profile. |

The profile endpoint is included as the first protected endpoint and provides a way to verify credentials in Swagger. It derives the user from the authenticated principal. The authentication routes retain the existing proposal's contracts.

## Authentication

- `AuthModule` and `UsersModule` use the existing global `PrismaService` through dependency injection. `AuthController` delegates to `AuthService`; `UsersService` owns user lookups and persistence.
- Registration accepts email and password only. Email is trimmed and normalized to lowercase, and validated as an email of at most 254 characters. New passwords require at least eight characters and at most 72 UTF-8 bytes, matching bcrypt's input limit. Registration uses the database's default `USER` role.
- Hash passwords with bcrypt (12 rounds). Store only the hash. User responses use explicit Prisma selections without `passwordHash`. The existing Prisma filter maps a duplicate email to `409`.
- Login checks the normalized email and bcrypt hash. An unknown account and an invalid password both produce `401` with a generic credential error. Password inputs are never included in responses.
- Use `@nestjs/jwt`, `@nestjs/passport`, `passport-jwt` and Passport. The JWT uses HS256 and the existing `JWT_SECRET` and `JWT_EXPIRES_IN` environment configuration. Include the user UUID as the `sub` claim and validate expiration, issuer and audience. The strategy looks up the current user and role in PostgreSQL and rejects a missing account.

## Authorization and ownership

- `JwtAuthGuard` checks for `@Public()` metadata and otherwise authenticates the Bearer token through Passport.
- `RolesGuard` reads `@Roles()` metadata and checks the authenticated user's current database role. Authenticated endpoints without a role restriction accept either account role. Invalid or absent tokens return `401`; an authenticated user without the required role receives `403`.
- `@CurrentUser()` exposes the typed authenticated principal to controllers. `GET /users/me` returns that principal's safe profile. Public registration and login use `@Public()`; the profile route uses `@UseGuards(JwtAuthGuard, RolesGuard)` and `@ApiBearerAuth()`.
- For subsequent trip, expense and conversation modules, the authenticated user ID will be passed from the controller or tool execution context into domain services. Trip lookups will filter by `id` and `userId`, expense lookups by trip ownership, and conversation lookups by `id` and `userId`. Missing or inaccessible owned resources produce `404`. The actual business services and their ownership tests are implemented at Stages 5 and 6, when those resources acquire REST access paths.
- The `ADMIN` role remains available for future role-restricted routes. The Stage 3 E2E suite will exercise a test-only role restriction; the application MVP has no administrative endpoint.

## Implementation and verification

1. Install compatible Nest JWT/Passport packages and bcrypt, and create the `auth` and `users` feature modules, DTOs and services.
2. Implement and register the approved Passport strategy, guards and decorators. Document status codes, Swagger request DTOs and safe response DTOs.
3. Add unit tests with mocked Prisma for hashing and registration, credential verification, token generation, duplicate registration and current-user lookups. Add E2E tests for valid and invalid authentication, role assignment, safe responses, protected profile access and forbidden roles.
4. Verify registration, login and protected profile access against the running local PostgreSQL application using an isolated temporary account. Run build, lint, unit tests and E2E tests in the required order.

This uses the existing Prisma `User` model and role enum. Approval covers the guard design and the proposed `/users/me` endpoint.

## Verification result

- `POST /auth/register`, `POST /auth/login` and `GET /users/me` work through the NestJS application and Swagger.
- The live PostgreSQL smoke test created two temporary users, verified actual bcrypt hashes, duplicate-email conflict, credential rejection, issued tokens, owner-specific profiles and protected endpoint rejection. Both temporary accounts were removed.
- Build, lint, 18 unit tests and nine E2E tests pass. Role-restricted behavior is verified through a test-only route.
- Dependencies are `@nestjs/jwt` 12.0.5, `@nestjs/passport` 12.0.2, `passport` 0.7.0, `passport-jwt` 4.0.1 and `bcrypt` 6.0.0.
