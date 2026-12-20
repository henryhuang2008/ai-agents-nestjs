import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Application setup (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    app = moduleRef.createNestApplication();
    configureApplication(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('serves Swagger UI', async () => {
    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .get('/docs')
      .expect(200);
  });

  it('publishes an OpenAPI document with JWT bearer authentication', async () => {
    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .get('/docs-json')
      .expect(200)
      .expect((response) => {
        expect(response.body).toMatchObject({
          info: { title: 'Travel Companion API' },
          components: {
            securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
          },
        });
      });
  });
});
