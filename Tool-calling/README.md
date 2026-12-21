# Travel Companion

Travel Companion is a NestJS REST API for conversational trip planning and expense tracking. It combines JWT authentication, PostgreSQL persistence, public travel data APIs, and DeepSeek/LangChain.js tool calling.

## Features

- User registration and JWT authentication
- Destination search, weather forecasts, public holidays and currency exchange rates
- Trip creation, listing, retrieval and budget summaries
- Expense recording with historical currency conversion
- Persistent conversations and assistant tool execution traces
- Swagger/OpenAPI documentation
- Idempotency protection for trip, expense and assistant message writes
- PostgreSQL-backed Prisma data model

## Architecture

- **Runtime:** Node.js 22 and TypeScript
- **Framework:** NestJS 12 with `@nestjs/platform-node`
- **Database:** PostgreSQL 17 and Prisma 7
- **AI:** DeepSeek through LangChain.js
- **Public APIs:** Open-Meteo, Nager.Date and Frankfurter
- **API documentation:** Swagger/OpenAPI
- **Testing:** Jest, Supertest and `@nestjs/testing`
- **Local infrastructure:** Docker Compose

```mermaid
flowchart LR
    Client --> API[NestJS REST API]
    API --> Auth[JWT authentication]
    API --> Domains[Trips and expenses]
    API --> Assistant[LangChain assistant]
    Assistant --> DeepSeek[DeepSeek model]
    Assistant --> Tools[Typed tool registry]
    Tools --> PublicAPIs[Open-Meteo / Nager.Date / Frankfurter]
    Domains --> Prisma[Prisma]
    Assistant --> Prisma
    Prisma --> PostgreSQL[(PostgreSQL)]
```

## Prerequisites

- Node.js 22.12 or newer
- npm
- Docker Desktop with Docker Compose
- A DeepSeek API key only for live assistant calls

## Quick start

From this directory:

```powershell
Copy-Item .env.example .env
npm ci
docker compose up -d --wait
npx prisma migrate deploy
npx prisma generate
npm run start:dev
```

Edit `.env` before starting:

- Set `POSTGRES_PASSWORD`.
- Use matching credentials in `DATABASE_URL` and `TEST_DATABASE_URL`.
- Set `JWT_SECRET` to a random string of at least 32 characters.
- Set `DEEPSEEK_API_KEY` to enable live assistant responses.

URL-encode special characters in database passwords used in PostgreSQL connection URLs.

Once running:

- Home: `http://localhost:3000` (redirects to Swagger UI)
- Swagger UI: `http://localhost:3000/docs`
- OpenAPI JSON: `http://localhost:3000/docs-json`

## Example workflow

1. Register with `POST /auth/register`.
2. Sign in with `POST /auth/login` and copy the `accessToken`.
3. Authorize Swagger with the bearer token.
4. Create a trip with `POST /trips`.
5. Record an expense with `POST /trips/{id}/expenses`.
6. Read the budget summary with `GET /trips/{id}/summary`.
7. Create a conversation with `POST /conversations`.
8. Send a message with `POST /conversations/{id}/messages`.

Assistant requests require an `Idempotency-Key` header. Trip and expense writes use the same pattern.

## Main API routes

| Route                              | Purpose                                     |
| ---------------------------------- | ------------------------------------------- |
| `POST /auth/register`              | Create an account                           |
| `POST /auth/login`                 | Obtain a JWT access token                   |
| `GET /users/me`                    | Get the authenticated user profile          |
| `POST /trips`                      | Create a trip                               |
| `GET /trips`                       | List the user's trips                       |
| `GET /trips/:id`                   | Retrieve a trip                             |
| `GET /trips/:id/summary`           | Retrieve trip spending and remaining budget |
| `POST /trips/:id/expenses`         | Record an expense                           |
| `GET /trips/:id/expenses`          | List trip expenses                          |
| `POST /conversations`              | Create a conversation                       |
| `GET /conversations/:id/messages`  | Read conversation history                   |
| `POST /conversations/:id/messages` | Submit a message and run the assistant      |

## Development commands

```powershell
npm run start:dev
npm run build
npm run lint
npm run test
npm run test:e2e
```

Database-backed E2E tests require `TEST_DATABASE_URL` and the migrated `travel_companion_test` database. When the variable is unset, those tests are skipped.

For the full local database setup and test database migration steps, see [Local development](docs/local-development.md).

## Useful documentation

- [Project plan](docs/plan.md)
- [LangChain tool-calling flow](docs/langchain-tool-calling-flow.md)
- [Local development](docs/local-development.md)
- [Prisma schema and migrations](docs/stage-2-schema.md)
- [Authentication](docs/stage-3-auth.md)
- [Public API integrations](docs/stage-4-public-apis.md)
- [Trips and expenses](docs/stage-5-domain-apis.md)
- [Conversation persistence](docs/stage-6-conversations.md)
- [AI assistant and tool execution](docs/stage-7-assistant.md)
- [Live demo walkthrough](docs/stage-8-demo.md)
