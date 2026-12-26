import { jest } from '@jest/globals';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NodeAdapter } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Application setup (e2e)', () => {
  const allowedOrigin = 'https://travel.example.com';
  let app: INestApplication;

  async function createApplication(corsOrigins: string[]) {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    const application = moduleRef.createNestApplication(new NodeAdapter());
    const config = moduleRef.get(ConfigService);
    const configSpy = jest
      .spyOn(config, 'get')
      .mockReturnValueOnce(corsOrigins);
    try {
      configureApplication(application);
    } finally {
      configSpy.mockRestore();
    }
    await application.init();
    return application;
  }

  beforeAll(async () => {
    app = await createApplication([allowedOrigin]);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('allows preflight for a bearer-authenticated conversation request', async () => {
    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .options('/conversations/6ee2d726-00ad-4fd9-9e07-13dca78ce489/messages')
      .set('Origin', allowedOrigin)
      .set('Access-Control-Request-Method', 'POST')
      .set(
        'Access-Control-Request-Headers',
        'authorization,content-type,idempotency-key',
      )
      .expect(204)
      .expect('Access-Control-Allow-Origin', allowedOrigin)
      .expect('Access-Control-Allow-Methods', /\bPOST\b/)
      .expect(
        'Access-Control-Allow-Headers',
        'Authorization,Content-Type,Idempotency-Key',
      )
      .expect('Vary', /\bOrigin\b/i);
  });

  it('includes CORS headers on the actual response while enforcing JWT authentication', async () => {
    const response = await request(
      app.getHttpServer() as Parameters<typeof request>[0],
    )
      .get('/users/me')
      .set('Origin', allowedOrigin)
      .expect(401)
      .expect('Access-Control-Allow-Origin', allowedOrigin);
    expect(
      response.headers['access-control-allow-credentials'],
    ).toBeUndefined();
  });

  it('does not grant CORS access to an unlisted origin', async () => {
    const client = request(
      app.getHttpServer() as Parameters<typeof request>[0],
    );
    const unlisted = 'https://travel.example.com.other.example';
    const preflight = await client
      .options('/auth/login')
      .set('Origin', unlisted)
      .set('Access-Control-Request-Method', 'POST');
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();

    const response = await client
      .get('/docs-json')
      .set('Origin', unlisted)
      .expect(200);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('disables CORS when the allowlist is empty', async () => {
    const application = await createApplication([]);
    try {
      const response = await request(application.getHttpServer())
        .get('/docs-json')
        .set('Origin', allowedOrigin)
        .expect(200);
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await application.close();
    }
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
