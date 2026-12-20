import { AIMessage, BaseMessage, ToolMessage } from '@langchain/core/messages';
import { INestApplication, ServiceUnavailableException } from '@nestjs/common';
import { NodeAdapter } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { jest } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/app.setup';
import { AssistantModelService } from '../src/assistant/model/assistant-model.service';
import { DestinationsService } from '../src/destinations/destinations.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SendMessageResponseDto } from '../src/conversations/dto/send-message-response.dto';
import { WeatherService } from '../src/weather/weather.service';

const describeWithDatabase = process.env.TEST_DATABASE_URL
  ? describe
  : describe.skip;

describeWithDatabase('Assistant tool calling (PostgreSQL e2e)', () => {
  jest.setTimeout(60000);
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let ownerId: string;
  const email = 'stage7-' + randomUUID() + '@example.invalid';
  const password = 'isolated-stage7-password';
  const invoke =
    jest.fn<
      (messages: BaseMessage[], allowTools: boolean) => Promise<AIMessage>
    >();
  const getForecast = jest.fn<() => Promise<unknown>>();
  const search = jest.fn(() =>
    Promise.resolve({
      query: 'Tokyo',
      matches: [
        {
          id: 1,
          name: 'Tokyo',
          countryCode: 'JP',
          latitude: 35.68,
          longitude: 139.69,
          timezone: 'Asia/Tokyo',
        },
      ],
      isAmbiguous: false,
      source: {
        provider: 'Open-Meteo',
        url: 'https://geocoding-api.open-meteo.com/v1/search',
        retrievedAt: '2026-12-19T12:00:00.000Z',
      },
    }),
  );
  const trip = {
    name: 'Stage 7 Tokyo',
    city: 'Tokyo',
    countryCode: 'JP',
    latitude: 35.68,
    longitude: 139.69,
    timezone: 'Asia/Tokyo',
    startDate: '2027-01-01',
    endDate: '2027-01-05',
    budgetAmount: '1000',
    budgetCurrency: 'USD',
  };
  function client() {
    return request(app.getHttpServer() as Parameters<typeof request>[0]);
  }
  async function conversation(): Promise<string> {
    const response = await client()
      .post('/conversations')
      .set('Authorization', 'Bearer ' + token)
      .expect(201);
    return (response.body as { id: string }).id;
  }
  function send(id: string, content: string, key: string) {
    return client()
      .post('/conversations/' + id + '/messages')
      .set('Authorization', 'Bearer ' + token)
      .set('Idempotency-Key', key)
      .send({ content });
  }
  function calls(
    ...items: { id: string; name: string; args: Record<string, unknown> }[]
  ) {
    return new AIMessage({
      content: '',
      tool_calls: items.map((item) => ({ ...item, type: 'tool_call' })),
    });
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AssistantModelService)
      .useValue({ bindTools: () => ({ invoke }) })
      .overrideProvider(DestinationsService)
      .useValue({ search })
      .overrideProvider(WeatherService)
      .useValue({ getForecast })
      .compile();
    app = module.createNestApplication(new NodeAdapter());
    configureApplication(app);
    await app.init();
    prisma = app.get(PrismaService);
    const registered = await client()
      .post('/auth/register')
      .send({ email, password })
      .expect(201);
    ownerId = (registered.body as { id: string }).id;
    const login = await client()
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    token = (login.body as { accessToken: string }).accessToken;
  });

  afterAll(async () => {
    try {
      if (prisma && ownerId) {
        await prisma.$transaction([
          prisma.conversation.deleteMany({ where: { userId: ownerId } }),
          prisma.trip.deleteMany({ where: { userId: ownerId } }),
          prisma.user.deleteMany({ where: { id: ownerId } }),
        ]);
      }
    } finally {
      await app?.close();
    }
  });

  beforeEach(() => {
    invoke.mockReset();
    search.mockClear();
    getForecast.mockReset();
  });

  it('reports available results when an optional provider fails and sanitizes the failure', async () => {
    const id = await conversation();
    const privateDetail = 'upstream-private-diagnostic';
    getForecast.mockRejectedValueOnce(
      new ServiceUnavailableException(privateDetail),
    );
    invoke
      .mockResolvedValueOnce(
        calls(
          {
            id: 'location',
            name: 'search_destinations',
            args: { query: 'Tokyo' },
          },
          {
            id: 'weather',
            name: 'get_weather_forecast',
            args: {
              latitude: 35.68,
              longitude: 139.69,
              startDate: '2026-12-20',
              endDate: '2026-12-20',
            },
          },
        ),
      )
      .mockImplementationOnce((messages) => {
        const results = messages.filter((message) =>
          ToolMessage.isInstance(message),
        );
        expect(results).toHaveLength(2);
        expect(results[0].content).toContain('Tokyo');
        expect(results[1].content).toContain('PROVIDER_UNAVAILABLE');
        expect(results[1].content).not.toContain(privateDetail);
        return Promise.resolve(
          new AIMessage('Tokyo was found. Weather is temporarily unavailable.'),
        );
      });
    const response = await send(
      id,
      'Find Tokyo and its weather',
      'partial',
    ).expect(201);
    const body = response.body as SendMessageResponseDto;
    expect(body.reply).toContain('Weather is temporarily unavailable');
    expect(body.sources.map((source) => source.provider)).toEqual([
      'Open-Meteo',
    ]);
    expect(body.toolTrace.map((trace) => trace.errorCode)).toEqual([
      null,
      'PROVIDER_UNAVAILABLE',
    ]);
    const toolResults = await prisma.message.findMany({
      where: { conversationId: id, role: 'TOOL' },
      select: { content: true },
    });
    expect(JSON.stringify(toolResults)).not.toContain(privateDetail);
  });

  it('rejects duplicate model call IDs before execution and recovers on retry', async () => {
    const id = await conversation();
    const content = 'Find Tokyo';
    invoke.mockResolvedValueOnce(
      calls(
        {
          id: 'duplicate-id',
          name: 'search_destinations',
          args: { query: 'Tokyo' },
        },
        { id: 'duplicate-id', name: 'list_trips', args: {} },
      ),
    );
    await send(id, content, 'malformed').expect(502);
    expect(search).not.toHaveBeenCalled();
    expect(
      await prisma.toolExecution.count({
        where: { message: { conversationId: id } },
      }),
    ).toBe(0);
    invoke
      .mockResolvedValueOnce(
        calls({
          id: 'valid-id',
          name: 'search_destinations',
          args: { query: 'Tokyo' },
        }),
      )
      .mockResolvedValueOnce(new AIMessage('Tokyo found.'));
    const retry = await send(id, content, 'malformed').expect(201);
    expect(
      (retry.body as SendMessageResponseDto).toolTrace.map(
        (trace) => trace.toolCallId,
      ),
    ).toEqual(['valid-id']);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('validates auth, correlates multiple results, handles unknown and invalid tools, and replays', async () => {
    const id = await conversation();
    await client()
      .post('/conversations/' + id + '/messages')
      .send({ content: 'Hello' })
      .expect(401);
    await send(id, '', 'invalid').expect(400);
    invoke
      .mockResolvedValueOnce(
        calls(
          { id: 'geo', name: 'search_destinations', args: { query: 'Tokyo' } },
          { id: 'list', name: 'list_trips', args: {} },
          {
            id: 'invalid',
            name: 'search_destinations',
            args: { query: 'Tokyo', userId: 'other' },
          },
          { id: 'unknown', name: 'unknown_tool', args: {} },
        ),
      )
      .mockImplementationOnce((messages) => {
        expect(
          messages
            .filter((message) => ToolMessage.isInstance(message))
            .map((message) => message.tool_call_id),
        ).toEqual(['geo', 'list', 'invalid', 'unknown']);
        return Promise.resolve(new AIMessage('Tokyo found.'));
      });
    const response = await send(
      id,
      'Find Tokyo and list my trips',
      'read',
    ).expect(201);
    const body = response.body as SendMessageResponseDto;
    expect(body.reply).toBe('Tokyo found.');
    expect(body.sources).toHaveLength(1);
    expect(body.toolTrace.map((trace) => trace.errorCode)).toEqual([
      null,
      null,
      'INVALID_ARGUMENTS',
      'UNKNOWN_TOOL',
    ]);
    expect(search).toHaveBeenCalledTimes(1);
    const replay = await send(
      id,
      'Find Tokyo and list my trips',
      'read',
    ).expect(201);
    expect(replay.body).toEqual(body);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('requires explicit write intent and deduplicates writes across dependent calls', async () => {
    const id = await conversation();
    invoke
      .mockResolvedValueOnce(
        calls({ id: 'denied', name: 'create_trip', args: trip }),
      )
      .mockResolvedValueOnce(new AIMessage('Please authorize saving.'));
    const denied = await send(
      id,
      'What might a Tokyo trip cost?',
      'denied',
    ).expect(201);
    expect((denied.body as SendMessageResponseDto).toolTrace[0].errorCode).toBe(
      'WRITE_NOT_AUTHORIZED',
    );
    expect(await prisma.trip.count({ where: { userId: ownerId } })).toBe(0);
    invoke.mockReset();
    invoke
      .mockResolvedValueOnce(
        calls({ id: 'save', name: 'create_trip', args: trip }),
      )
      .mockImplementationOnce(async (messages) => {
        const result = messages.find(
          (message) =>
            ToolMessage.isInstance(message) && message.tool_call_id === 'save',
        );
        expect(result).toBeDefined();
        const saved = await prisma.trip.findFirstOrThrow({
          where: { userId: ownerId },
        });
        return calls(
          {
            id: 'duplicate',
            name: 'create_trip',
            args: { ...trip, budgetAmount: '1000.00' },
          },
          {
            id: 'summary',
            name: 'get_trip_summary',
            args: { tripId: saved.id },
          },
        );
      })
      .mockResolvedValueOnce(
        new AIMessage('Trip saved and summary retrieved.'),
      );
    const saved = await send(
      id,
      'Create a trip to Tokyo with a USD 1000 budget.',
      'save',
    ).expect(201);
    expect(
      (saved.body as SendMessageResponseDto).toolTrace.map(
        (trace) => trace.status,
      ),
    ).toEqual(['SUCCEEDED', 'SUCCEEDED', 'SUCCEEDED']);
    expect(await prisma.trip.count({ where: { userId: ownerId } })).toBe(1);
    const replay = await send(
      id,
      'Create a trip to Tokyo with a USD 1000 budget.',
      'save',
    ).expect(201);
    expect(replay.body).toEqual(saved.body);
    expect(invoke).toHaveBeenCalledTimes(3);
  });

  it('forces a final response at the configured iteration limit', async () => {
    const id = await conversation();
    invoke.mockImplementation((_messages, allowTools) =>
      Promise.resolve(
        allowTools
          ? calls({ id: randomUUID(), name: 'list_trips', args: {} })
          : new AIMessage('Tool limit reached.'),
      ),
    );
    const response = await send(id, 'List my trips', 'limit').expect(201);
    expect((response.body as SendMessageResponseDto).reply).toBe(
      'Tool limit reached.',
    );
    expect(invoke.mock.calls.at(-1)?.[1]).toBe(false);
  });
});
