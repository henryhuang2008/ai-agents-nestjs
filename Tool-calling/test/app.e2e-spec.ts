import { INestApplication } from '@nestjs/common';
import { NodeAdapter } from '@nestjs/platform-node';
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

    app = moduleRef.createNestApplication(new NodeAdapter());
    configureApplication(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('redirects the home page to Swagger UI', async () => {
    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .get('/')
      .expect(302)
      .expect('Location', '/docs');
  });

  it('serves Swagger UI and its assets through NodeAdapter', async () => {
    expect(app.getHttpAdapter()).toBeInstanceOf(NodeAdapter);
    const client = request(
      app.getHttpServer() as Parameters<typeof request>[0],
    );
    await client
      .get('/docs')
      .expect(200)
      .expect('Content-Type', /text\/html/);
    await client
      .get('/docs/')
      .expect(200)
      .expect('Content-Type', /text\/html/);
    await client
      .get('/docs/swagger-ui.css')
      .expect(200)
      .expect('Content-Type', /text\/css/);
    await client
      .get('/docs/swagger-ui-bundle.js')
      .expect(200)
      .expect('Content-Type', /javascript/);
    await client
      .get('/docs/swagger-ui-init.js')
      .expect(200)
      .expect('Content-Type', /javascript/);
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
