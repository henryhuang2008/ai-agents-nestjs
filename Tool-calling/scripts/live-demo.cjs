/* Repeatable live integration demo. Run after npm run build with the local test DB. */
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { config } = require('dotenv');

config({ quiet: true });
const database = new URL(process.env.TEST_DATABASE_URL ?? '');
assert(
  ['localhost', '127.0.0.1'].includes(database.hostname) &&
    database.pathname === '/travel_companion_test',
  'TEST_DATABASE_URL must point to the dedicated local travel_companion_test database',
);
assert(
  process.env.DEEPSEEK_API_KEY,
  'Configure DEEPSEEK_API_KEY before the live demo',
);
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';

const { NestFactory } = require('@nestjs/core');
const { NodeAdapter } = require('@nestjs/platform-node');
const { AppModule } = require('../dist/src/app.module');
const { configureApplication } = require('../dist/src/app.setup');
const { PrismaService } = require('../dist/src/prisma/prisma.service');
const { Decimal } = require('../dist/src/common/domain/domain-values');

function tokyoDate(offset) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const date = new Date(today + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

const startDate = tokyoDate(-1);
const forecastDate = tokyoDate(1);
const endDate = tokyoDate(4);
const holidayYear = Number(forecastDate.slice(0, 4)) + 1;
const name = 'Stage 8 Tokyo demo';
const email = 'stage8-live-' + randomUUID() + '@example.invalid';
const otherEmail = 'stage8-live-' + randomUUID() + '@example.invalid';
const password = randomUUID() + '-Demo';
const logs = [];
const logger = Object.fromEntries(
  ['log', 'error', 'warn', 'debug', 'verbose', 'fatal'].map((level) => [
    level,
    (...args) =>
      logs.push(
        args
          .map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
          .join(' '),
      ),
  ]),
);
const sensitive = [
  password,
  process.env.DEEPSEEK_API_KEY,
  process.env.JWT_SECRET,
  process.env.DATABASE_URL,
].filter(Boolean);

function assertSafe(value) {
  const serialized = JSON.stringify(value);
  for (const secret of sensitive)
    assert(!serialized.includes(secret), 'Sensitive value appeared in output');
  assert(
    !/\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/.test(serialized),
    'Password hash appeared in output',
  );
  assert(
    !/"(?:passwordHash|requestHash|operationKey|idempotencyKey)"\s*:/.test(
      serialized,
    ),
    'Internal field appeared in response',
  );
}

function report(label, details) {
  assertSafe(details);
  console.log(JSON.stringify({ check: label, ...details }));
}

let app;
let origin;
async function boot() {
  app = await NestFactory.create(AppModule, new NodeAdapter(), { logger });
  configureApplication(app);
  await app.listen(0, '127.0.0.1');
  origin = await app.getUrl();
}

async function http(
  method,
  path,
  { token, key, body, status = 200, secretResponse = false } = {},
) {
  const response = await fetch(origin + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(600_000),
  });
  assert.equal(
    response.status,
    status,
    method + ' ' + path + ' returned an unexpected status',
  );
  const value = await response.json();
  if (!secretResponse) assertSafe(value);
  return value;
}

async function account(address) {
  const user = await http('POST', '/auth/register', {
    body: { email: address, password },
    status: 201,
  });
  const login = await http('POST', '/auth/login', {
    body: { email: address, password },
    secretResponse: true,
  });
  assert(
    typeof login.accessToken === 'string' && login.accessToken.length > 0,
    'Login did not issue a token',
  );
  sensitive.push(login.accessToken);
  return { id: user.id, token: login.accessToken };
}

async function toolData(conversationId, turnId, name) {
  const prisma = app.get(PrismaService);
  const messages = await prisma.message.findMany({
    where: { conversationId, turnId },
    orderBy: { sequence: 'asc' },
    select: { role: true, toolCalls: true, toolCallId: true, content: true },
  });
  for (let index = 0; index < messages.length; index++) {
    const record = messages[index];
    const ids = (Array.isArray(record.toolCalls) ? record.toolCalls : [])
      .filter((call) => call.name === name)
      .map((call) => call.id);
    if (!ids.length) continue;
    while (messages[index + 1]?.role === 'TOOL') {
      const result = messages[++index];
      if (ids.includes(result.toolCallId)) {
        const envelope = JSON.parse(result.content);
        if (envelope.ok) return envelope.data;
      }
    }
  }
  assert.fail('Expected a persisted successful tool result for ' + name);
}

function requireTools(response, names) {
  for (const name of names) {
    assert(
      response.toolTrace.some(
        (trace) => trace.toolName === name && trace.status === 'SUCCEEDED',
      ),
      'Missing successful tool: ' + name,
    );
  }
  for (const source of response.sources) {
    assert(
      Number.isFinite(Date.parse(source.retrievedAt)),
      'Invalid source retrieval date',
    );
    if (source.url) assert.equal(new URL(source.url).protocol, 'https:');
  }
}

function requireAmount(reply, amount) {
  const numbers = reply.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) ?? [];
  assert(
    numbers.some((number) => new Decimal(number).equals(amount)),
    'Assistant reply omitted an expected amount',
  );
}

async function main() {
  await boot();
  try {
    const swagger = await fetch(origin + '/docs/');
    assert.equal(swagger.status, 200);
    assert(
      (await swagger.text()).includes('swagger-ui'),
      'Swagger UI is unavailable',
    );
    const document = await http('GET', '/docs-json');
    assert(
      document.paths['/auth/register'].post &&
        document.paths['/auth/login'].post,
    );
    assert(document.paths['/conversations/{id}/messages'].post.security);
    const owner = await account(email);
    const other = await account(otherEmail);
    const { token } = owner;
    await http('GET', '/users/me', { token });
    const conversation = await http('POST', '/conversations', {
      token,
      status: 201,
    });
    const path = '/conversations/' + conversation.id + '/messages';
    const send = (content, key) =>
      http('POST', path, { token, key, body: { content }, status: 201 });
    report('Swagger contract, registration and JWT login', { passed: true });

    const planPrompt =
      'Find Tokyo, Japan using search_destinations with query Tokyo. Use the Japanese match to call get_weather_forecast for ' +
      forecastDate +
      ' only. Also call get_public_holidays for Japan from ' +
      holidayYear +
      '-01-01 to ' +
      holidayYear +
      '-01-03, and get_exchange_rate for latest USD to JPY. Tell me the forecast, national holidays and value of 100 USD in JPY, including provider names and effective dates in YYYY-MM-DD format.';
    const planned = await send(planPrompt, 'plan');
    requireTools(planned, [
      'search_destinations',
      'get_weather_forecast',
      'get_public_holidays',
      'get_exchange_rate',
    ]);
    const city = await toolData(
      conversation.id,
      planned.turnId,
      'search_destinations',
    );
    const weather = await toolData(
      conversation.id,
      planned.turnId,
      'get_weather_forecast',
    );
    const holidays = await toolData(
      conversation.id,
      planned.turnId,
      'get_public_holidays',
    );
    const latest = await toolData(
      conversation.id,
      planned.turnId,
      'get_exchange_rate',
    );
    assert(
      city.matches.some(
        (match) =>
          match.countryCode === 'JP' && match.timezone === 'Asia/Tokyo',
      ),
    );
    assert(
      weather.daily.some(
        (day) => day.date === forecastDate && day.temperatureMax !== null,
      ),
    );
    assert(
      holidays.holidays.some(
        (holiday) => holiday.date === holidayYear + '-01-01',
      ),
    );
    assert.equal(latest.base, 'USD');
    assert.equal(latest.quote, 'JPY');
    assert(latest.effectiveDate <= tokyoDate(0));
    assert.deepEqual(
      new Set(planned.sources.map((source) => source.provider)),
      new Set(['Open-Meteo', 'Nager.Date', 'Frankfurter']),
    );
    requireAmount(planned.reply, latest.rate);
    requireAmount(planned.reply, new Decimal(latest.rate).times(100));
    assert(
      planned.reply.includes(latest.effectiveDate),
      'Assistant reply omitted the effective FX date',
    );
    report('Live Tokyo planning', {
      forecast: weather.daily,
      holidays: holidays.holidays,
      rate: latest.rate,
      effectiveDate: latest.effectiveDate,
      sources: planned.sources,
      reply: planned.reply,
    });

    const tripPrompt =
      'Create a trip named ' +
      name +
      ' in Tokyo, Japan, using the resolved Tokyo coordinates and Asia/Tokyo timezone from the previous result, from ' +
      startDate +
      ' to ' +
      endDate +
      ', with a budget of exactly 1500 USD.';
    const created = await send(tripPrompt, 'trip');
    requireTools(created, ['create_trip']);
    const list = await http('GET', '/trips', { token });
    assert.equal(list.items.length, 1);
    const trip = await http('GET', '/trips/' + list.items[0].id, { token });
    assert.equal(trip.name, name);
    assert.equal(trip.budgetAmount, '1500.00');
    assert.equal(trip.budgetCurrency, 'USD');
    assert.equal(trip.startDate, startDate);
    assert.equal(trip.endDate, endDate);
    report('Saved trip verified through REST', {
      name: trip.name,
      budget: trip.budgetAmount,
      currency: trip.budgetCurrency,
      startDate,
      endDate,
    });

    const expensePrompt =
      'Record an expense on my ' +
      name +
      ' trip (ID ' +
      trip.id +
      ') for exactly 12000 JPY, category FOOD, description Stage 8 dinner, expense date ' +
      startDate +
      ', using record_expense. Then use get_trip_summary to tell me the USD conversion, actual effective FX date (YYYY-MM-DD) and remaining budget.';
    const recorded = await send(expensePrompt, 'expense');
    requireTools(recorded, ['record_expense', 'get_trip_summary']);
    assert(
      recorded.sources.some(
        (source) =>
          source.provider === 'Frankfurter' &&
          new URL(source.url).pathname.endsWith(startDate),
      ),
    );
    const expenses = await http('GET', '/trips/' + trip.id + '/expenses', {
      token,
    });
    assert.equal(expenses.items.length, 1);
    const expense = expenses.items[0];
    assert.equal(expense.amount, '12000');
    assert.equal(expense.currency, 'JPY');
    assert.equal(expense.convertedCurrency, 'USD');
    assert.equal(expense.expenseDate, startDate);
    assert(expense.fxRateDate <= startDate);
    assert.equal(
      expense.convertedAmount,
      new Decimal(expense.amount).times(expense.fxRate).toFixed(2),
    );
    const summary = await http('GET', '/trips/' + trip.id + '/summary', {
      token,
    });
    assert.equal(summary.totalSpent, expense.convertedAmount);
    assert.equal(
      summary.remainingBudget,
      new Decimal('1500').minus(expense.convertedAmount).toFixed(2),
    );
    requireAmount(recorded.reply, expense.convertedAmount);
    requireAmount(recorded.reply, summary.remainingBudget);
    assert(
      recorded.reply.includes(expense.fxRateDate),
      'Assistant reply omitted the historical FX date',
    );
    assert.deepEqual(await send(expensePrompt, 'expense'), recorded);
    assert.equal(
      (await http('GET', '/trips/' + trip.id + '/expenses', { token })).items
        .length,
      1,
    );
    report('Historical expense, summary and idempotent replay', {
      original: expense.amount + ' JPY',
      converted: expense.convertedAmount + ' USD',
      fxRate: expense.fxRate,
      fxRateDate: expense.fxRateDate,
      remainingBudget: summary.remainingBudget + ' USD',
      sources: recorded.sources,
      reply: recorded.reply,
    });

    const combined = await send(
      'Look up my saved ' +
        name +
        ' using get_trip with ID ' +
        trip.id +
        '. Use its saved coordinates for get_weather_forecast for ' +
        forecastDate +
        ', and get_exchange_rate for latest USD to JPY. Also use get_trip_summary to report my remaining budget. Summarize together.',
      'combined',
    );
    requireTools(combined, [
      'get_trip',
      'get_weather_forecast',
      'get_exchange_rate',
      'get_trip_summary',
    ]);
    report('Combined database and provider query', {
      tools: combined.toolTrace.map((trace) => trace.toolName),
      sources: combined.sources,
    });

    await http('GET', '/trips/' + trip.id, { token: other.token, status: 404 });
    await http('GET', path, { token: other.token, status: 404 });
    await http('POST', path, {
      token: other.token,
      key: 'blocked',
      body: { content: 'List trips' },
      status: 404,
    });
    await http('GET', '/trips', { token: 'invalid-token', status: 401 });
    report('Cross-user and invalid-token rejection', { passed: true });

    const historyBefore = await http('GET', path + '?limit=100', { token });
    assert(
      historyBefore.items.some(
        (message) => message.id === recorded.assistantMessageId,
      ),
    );
    await app.close();
    app = undefined;
    await boot();
    assert.deepEqual(await http('GET', '/trips/' + trip.id, { token }), trip);
    assert.deepEqual(
      await http('GET', '/trips/' + trip.id + '/expenses', { token }),
      expenses,
    );
    assert.deepEqual(
      await http('GET', '/trips/' + trip.id + '/summary', { token }),
      summary,
    );
    assert.deepEqual(
      await http('GET', path + '?limit=100', { token }),
      historyBefore,
    );
    assert.deepEqual(await send(expensePrompt, 'expense'), recorded);
    const followup = await send(
      'For the same saved Tokyo trip from our conversation, use get_trip_summary to show the recorded spending and remaining budget again.',
      'after-restart',
    );
    requireTools(followup, ['get_trip_summary']);
    report('Restart and conversation replay', {
      messagesBefore: historyBefore.items.length,
      persistedExpenseCount: expenses.items.length,
      remainingBudget: summary.remainingBudget,
      replayMatched: true,
      followupTool: 'get_trip_summary',
    });

    // Inspect safe persisted traces without copying their private contents to the console.
    const prisma = app.get(PrismaService);
    const traces = await prisma.toolExecution.findMany({
      where: { message: { conversationId: conversation.id } },
      select: { toolName: true, arguments: true, resultSummary: true },
    });
    assertSafe(traces);
    assertSafe(logs);
    report('Trace and log secret checks', {
      traces: traces.length,
      capturedLogEntries: logs.length,
      passed: true,
    });
  } finally {
    if (!app) await boot();
    const prisma = app.get(PrismaService);
    const users = await prisma.user.findMany({
      where: { email: { in: [email, otherEmail] } },
      select: { id: true },
    });
    const userIds = users.map((user) => user.id);
    try {
      await prisma.$transaction([
        prisma.expense.deleteMany({
          where: { trip: { userId: { in: userIds } } },
        }),
        prisma.trip.deleteMany({ where: { userId: { in: userIds } } }),
        prisma.conversation.deleteMany({ where: { userId: { in: userIds } } }),
        prisma.user.deleteMany({ where: { id: { in: userIds } } }),
      ]);
      assert.equal(
        await prisma.user.count({
          where: { email: { in: [email, otherEmail] } },
        }),
        0,
      );
      report('Temporary fixture cleanup', { passed: true });
    } finally {
      await app.close();
    }
  }
}

main().catch((error) => {
  // Avoid emitting upstream responses, headers or credentials if a live provider fails.
  console.error(
    'Live demo failed:',
    error instanceof assert.AssertionError ? error.message : error.name,
  );
  process.exitCode = 1;
});
