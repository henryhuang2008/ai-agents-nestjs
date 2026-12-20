import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { z } from 'zod';
import type { Environment } from '../../config/environment.js';
import { HttpClientError } from './http-client.error.js';

const MAX_RESPONSE_BYTES = 1024 * 1024;

@Injectable()
export class HttpClientService {
  constructor(private readonly config: ConfigService<Environment, true>) {}

  async getJson<T>(url: URL, schema: z.ZodType<T>): Promise<T> {
    const signal = AbortSignal.timeout(
      this.config.get('HTTP_TIMEOUT_MS', { infer: true }),
    );
    try {
      const response = await fetch(url, {
        signal,
        redirect: 'error',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new HttpClientError(
          'status',
          `Provider returned HTTP ${response.status}.`,
          response.status,
        );
      }
      const content = await this.readBody(response);
      let data: unknown;
      try {
        data = JSON.parse(content);
      } catch {
        throw new HttpClientError(
          'invalid-response',
          'Provider returned invalid JSON.',
        );
      }
      const parsed = schema.safeParse(data);
      if (!parsed.success) {
        throw new HttpClientError(
          'invalid-response',
          'Provider response has an unexpected structure.',
        );
      }
      return parsed.data;
    } catch (error) {
      if (error instanceof HttpClientError) throw error;
      if (signal.aborted)
        throw new HttpClientError('timeout', 'Provider request timed out.');
      throw new HttpClientError('network', 'Provider network request failed.');
    }
  }

  private async readBody(response: Response): Promise<string> {
    if (!response.body) return '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let content = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return content + decoder.decode();
        size += value.byteLength;
        if (size > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          throw new HttpClientError(
            'invalid-response',
            'Provider response exceeded the size limit.',
          );
        }
        content += decoder.decode(value, { stream: true });
      }
    } finally {
      reader.releaseLock();
    }
  }
}
