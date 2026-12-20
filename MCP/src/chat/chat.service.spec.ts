import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { AIMessage } from '@langchain/core/messages';
import { tool } from '@langchain/core/tools';
import { ChatDeepSeek } from '@langchain/deepseek';
import { MCPAdapter } from '@langchain/mcp-adapters';
import { z } from 'zod';
import { ChatService } from './chat.service.js';

describe('ChatService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reports that a DeepSeek key is required before connecting', async () => {
    const service = new ChatService(
      new ConfigService({ DEEPSEEK_API_KEY: '' }),
    );
    await expect(service.chat('What is the capital of Japan?')).rejects.toThrow(
      'DeepSeek API key is not configured',
    );
    await service.onModuleDestroy();
  });

  it('executes chained tools and collects actual sources with mocked model and adapter', async () => {
    const getCountry = jest.fn(async ({ name }: { name: string }) =>
      JSON.stringify({
        countries: [{ name, countryCode: 'JP', capital: 'Tokyo' }],
        sources: [
          {
            provider: 'API Countries',
            url: 'https://countries.dev/countries/name/Japan',
          },
        ],
      }),
    );
    const getHolidays = jest.fn(
      async (input: { countryCode: string; year: number }) =>
        JSON.stringify({
          ...input,
          holidays: [],
          sources: [
            {
              provider: 'Nager.Date',
              url: 'https://date.nager.at/api/v3/PublicHolidays/2027/JP',
            },
          ],
        }),
    );
    const country = tool(getCountry, {
      name: 'get_country',
      description: 'Get country',
      schema: z.object({ name: z.string() }),
    });
    const holidays = tool(getHolidays, {
      name: 'get_public_holidays',
      description: 'Get holidays',
      schema: z.object({ countryCode: z.string(), year: z.number() }),
    });
    jest
      .spyOn(MCPAdapter.prototype, 'listTools')
      .mockResolvedValue([country, holidays]);
    jest
      .spyOn(ChatDeepSeek.prototype, '_generate')
      .mockResolvedValueOnce({
        generations: [
          {
            text: '',
            message: new AIMessage({
              content: '',
              tool_calls: [
                { id: 'country', name: 'get_country', args: { name: 'Japan' } },
              ],
            }),
          },
        ],
      })
      .mockResolvedValueOnce({
        generations: [
          {
            text: '',
            message: new AIMessage({
              content: '',
              tool_calls: [
                {
                  id: 'holidays',
                  name: 'get_public_holidays',
                  args: { countryCode: 'JP', year: 2027 },
                },
              ],
            }),
          },
        ],
      })
      .mockResolvedValueOnce({
        generations: [
          {
            text: 'Tokyo is the capital of Japan.',
            message: new AIMessage('Tokyo is the capital of Japan.'),
          },
        ],
      });
    const service = new ChatService(
      new ConfigService({
        HOST: '127.0.0.1',
        PORT: 3000,
        DEEPSEEK_API_KEY: 'mock-key',
        DEEPSEEK_MODEL: 'deepseek-v4-pro',
      }),
    );
    try {
      const result = await service.chat(
        'Find Japan’s capital and holidays in 2027.',
      );
      expect(result.answer).toContain('Tokyo');
      expect(result.sources.map(({ provider }) => provider)).toEqual([
        'API Countries',
        'Nager.Date',
      ]);
      expect(getCountry).toHaveBeenCalled();
      expect(getHolidays.mock.calls[0][0]).toEqual({
        countryCode: 'JP',
        year: 2027,
      });
    } finally {
      await service.onModuleDestroy();
    }
  });

  it('returns a safe service error when MCP discovery fails', async () => {
    jest
      .spyOn(MCPAdapter.prototype, 'listTools')
      .mockRejectedValue(new Error('Connection failed'));
    const service = new ChatService(
      new ConfigService({
        HOST: '127.0.0.1',
        PORT: 3000,
        DEEPSEEK_API_KEY: 'mock-key',
        DEEPSEEK_MODEL: 'deepseek-v4-pro',
      }),
    );
    try {
      await expect(service.chat('Hello')).rejects.toThrow(
        'The AI agent is currently unavailable.',
      );
    } finally {
      await service.onModuleDestroy();
    }
  });
});
