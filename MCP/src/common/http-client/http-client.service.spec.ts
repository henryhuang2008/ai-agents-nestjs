import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { HttpClientService } from './http-client.service.js';

describe('HttpClientService', () => {
  const url = new URL('https://example.com/data');
  const schema = z.object({ name: z.string() });
  const service = new HttpClientService(
    new ConfigService({ HTTP_TIMEOUT_MS: 10000 }),
  );

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('validates and returns JSON', async () => {
    const fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ name: 'Japan' }));
    await expect(service.getJson(url, schema)).resolves.toEqual({
      name: 'Japan',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      url,
      expect.objectContaining({ redirect: 'error' }),
    );
  });

  it.each([404, 429, 503])('preserves HTTP status %i', async (status) => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status }));
    await expect(service.getJson(url, schema)).rejects.toMatchObject({
      kind: 'status',
      status,
    });
  });

  it.each(['invalid json', '{"name":5}', 'x'.repeat(1024 * 1024 + 1)])(
    'rejects invalid or oversized data',
    async (body) => {
      jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body));
      await expect(service.getJson(url, schema)).rejects.toMatchObject({
        kind: 'invalid-response',
      });
    },
  );

  it('reports a timeout', async () => {
    const shortTimeout = new HttpClientService(
      new ConfigService({ HTTP_TIMEOUT_MS: 5 }),
    );
    jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (_url, options) => {
        return new Promise<Response>((_resolve, reject) => {
          options?.signal?.addEventListener(
            'abort',
            () => reject(options.signal?.reason),
            { once: true },
          );
        });
      });
    await expect(shortTimeout.getJson(url, schema)).rejects.toMatchObject({
      kind: 'timeout',
    });
  });
});
