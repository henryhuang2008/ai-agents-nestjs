import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { INestApplication, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NodeAdapter } from '@nestjs/platform-node';
import request from 'supertest';
import { ChatController } from '../src/chat/chat.controller.js';
import { ChatService } from '../src/chat/chat.service.js';
import { configureApplication } from '../src/app.setup.js';

describe('POST /chat', () => {
  let app: INestApplication;
  const chat = jest.fn<ChatService['chat']>();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [{ provide: ChatService, useValue: { chat } }],
    }).compile();
    app = module.createNestApplication(new NodeAdapter());
    configureApplication(app);
    await app.init();
  });
  afterAll(async () => app.close());

  it('returns a JSON answer and sources', async () => {
    chat.mockResolvedValueOnce({
      answer: 'Tokyo',
      sources: [
        {
          provider: 'API Countries',
          url: 'https://countries.dev/countries/name/Japan',
        },
      ],
    });
    await request(app.getHttpServer())
      .post('/chat')
      .send({ message: 'Capital of Japan?' })
      .expect(200)
      .expect(({ body }) => {
        expect(body.answer).toBe('Tokyo');
        expect(body.sources).toHaveLength(1);
      });
  });

  it.each([
    {},
    { message: '  ' },
    { message: 5 },
    { message: 'test', unexpected: true },
  ])('rejects invalid inputs', async (body) => {
    await request(app.getHttpServer()).post('/chat').send(body).expect(400);
  });

  it('reports an unavailable model', async () => {
    chat.mockRejectedValueOnce(
      new ServiceUnavailableException('DeepSeek API key is not configured.'),
    );
    await request(app.getHttpServer())
      .post('/chat')
      .send({ message: 'Hello' })
      .expect(503);
  });
});
