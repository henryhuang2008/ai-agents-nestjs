# Stage 5 — Trip and expense REST APIs

**Status:** Complete. Build, lint, 73 unit tests, 14 E2E tests and the live Frankfurter-to-PostgreSQL verification passed.

The six authenticated endpoints implement the approved routes in the project plan. The Prisma schema and JWT guard design from the earlier stages support these domain services.

## REST contracts

| Method and path | Request | Successful response |
|---|---|---|
| `POST /trips` | Trip body and `Idempotency-Key` | `201` owned trip |
| `GET /trips` | Optional `status`, `cursor`, `limit` | `200` `{ items, nextCursor }` |
| `GET /trips/:id` | Trip UUID | `200` owned trip |
| `POST /trips/:id/expenses` | Trip UUID, expense body, `Idempotency-Key` | `201` expense with stored FX data |
| `GET /trips/:id/expenses` | Optional `category`, `startDate`, `endDate`, `cursor`, `limit` | `200` `{ items, nextCursor }` |
| `GET /trips/:id/summary` | Trip UUID | `200` budget and spending breakdown |

All endpoints require a valid Bearer token. The services derive ownership from the authenticated user ID and scope Prisma queries to it. A resource or cursor outside the user's ownership returns `404`. Validation errors return `400`, missing/invalid tokens return `401`, and conflicting operation keys return `409`. A temporarily unavailable exchange-rate provider returns `503` and an invalid provider response returns `502`.

List pagination defaults to 20 items and accepts 1–100. Trips sort by creation date and ID descending. Expenses sort by expense date and ID descending. Supply the returned `nextCursor` with the same filters for subsequent pages. A null cursor means the end of the list.

## Trip creation

Use `POST /trips` through Swagger after signing in. Provide a distinct `Idempotency-Key` and a resolved destination:

```json
{
  "name": "Tokyo spring trip",
  "city": "Tokyo",
  "countryCode": "JP",
  "latitude": 35.6895,
  "longitude": 139.69171,
  "timezone": "Asia/Tokyo",
  "startDate": "2027-04-15",
  "endDate": "2027-04-20",
  "budgetAmount": "1500.00",
  "budgetCurrency": "USD"
}
```

The destination fields are validated and the coordinates are stored to six decimal places. Dates are calendar dates with an inclusive end date. Status is evaluated against the current calendar date in the trip's destination timezone: `UPCOMING`, `ACTIVE` or `COMPLETED`.

Budget values and expense amounts are decimal strings, with at most 15 integer digits and four fractional digits. Values must be positive and fit the currency's minor-unit precision. Responses format amounts to that currency's precision. For example, USD uses two decimal places and JPY uses zero.

## Expense creation and exchange rates

Use `POST /trips/{id}/expenses` with the saved trip ID and a new `Idempotency-Key`:

```json
{
  "category": "FOOD",
  "description": "Dinner",
  "amount": "12000",
  "currency": "JPY",
  "expenseDate": "2024-01-06"
}
```

Supported categories are `FOOD`, `TRANSPORT`, `ACCOMMODATION`, `ACTIVITIES`, `SHOPPING` and `OTHER`. Expense dates can precede departure for reservations or other prepaid spending. A future date in the destination timezone is rejected. Cross-currency expense dates must also be supported by Frankfurter.

For cross-currency expenses, the service obtains a historical Frankfurter reference rate using the expense date and the trip's saved budget currency. It stores the original and converted amounts and currencies, the reference rate at the schema's 12-fractional-digit precision, and the actual effective provider date. The converted amount is calculated using high-precision decimal arithmetic and half-up rounding to the target currency's minor units. Same-currency expenses use rate `1` and the expense date, calculated locally.

One atomic Prisma creation persists the complete expense. The trip association is constrained to the authenticated owner. Required rate data is obtained before inserting an expense, and the database's unique constraints enforce write deduplication. An exact retry returns the originally recorded row. A key reused with different normalized input returns `409`. If a concurrent identical request wins the insert, the service retrieves the winning row and verifies its normalized request hash.

## Budget summary

`GET /trips/{id}/summary` returns the budget amount, total spent, remaining budget and daily/category totals in the trip budget currency. All totals come from PostgreSQL aggregation of previously stored converted amounts. A zero-expense trip returns `0.00` for USD spending, its full remaining budget and empty breakdowns. Overspending produces a signed negative remaining amount.

Example from the verified live integration (historical Frankfurter reference data):

```json
{
  "budgetCurrency": "USD",
  "budgetAmount": "1500.00",
  "totalSpent": "82.65",
  "remainingBudget": "1417.35",
  "dailyTotals": [{ "date": "2024-01-06", "amount": "82.65" }],
  "categoryTotals": [{ "category": "FOOD", "amount": "82.65" }]
}
```

The observed exchange rate was `0.0068872`, effective January 5, 2024 for the request dated January 6. Reference rates depend on provider data and query dates.

## Database testing

Stage 5 uses a dedicated local PostgreSQL database named `travel_companion_test` for its real database E2E suite. Unit tests continue to mock Prisma, and the domain E2E suite mocks exchange-rate responses for repeatability. The suite registers isolated users and verifies concurrent idempotency, owner-scoped queries, pagination, currency conversion and zero/negative/positive budget summaries. It deletes only its own fixture records. The separate live smoke test uses the actual Frankfurter integration and the same test database, with its temporary user, trip and expense removed after verification.

See [local development](local-development.md) for the test database setup and Swagger walkthrough.
