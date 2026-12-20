# Prisma Schema & Migration Guidelines

## Naming Conventions
- **Models:** Singular `PascalCase` (e.g., `User`, `OrderItem`).
- **Fields:** `camelCase` (e.g., `createdAt`, `passwordHash`).
- **Database Tables & Columns:** Map models to plural `snake_case` tables using `@@map("users")` and multi-word columns using `@map("created_at")`.
- **Enums:** `PascalCase` for enum names, `SCREAMING_SNAKE_CASE` for values.

## Schema Standards
- Every model must include `id` (`@id @default(cuid())` or `@default(uuid())`), `createdAt DateTime @default(now())`, and `updatedAt DateTime @updatedAt`.
- Add `@@index([...])` on all foreign keys and frequently queried filter/sort fields.
- Define explicit `onDelete` behavior (`Cascade`, `SetNull`, or `Restrict`) on every `@relation`.

## Migration Workflow
- Never edit existing applied migration SQL files in `prisma/migrations/`.
- Always generate a new migration when changing `schema.prisma`:
  `npx prisma migrate dev --name <descriptive_snake_case_name>`
- Run `npx prisma generate` immediately after schema updates so TypeScript types stay in sync.
- Keep `prisma/seed.ts` idempotent using `prisma.<model>.upsert(...)`.
