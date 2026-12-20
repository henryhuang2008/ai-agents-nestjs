import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NodeAdapter } from '@nestjs/platform-node';
import { MCPAdapter } from '@langchain/mcp-adapters';
import request from 'supertest';
import { McpController } from '../src/mcp/mcp.controller.js';
import { McpService } from '../src/mcp/mcp.service.js';
import { CountriesService } from '../src/public-apis/countries.service.js';
import { HolidaysService } from '../src/public-apis/holidays.service.js';
import { HttpClientError } from '../src/common/http-client/http-client.error.js';

describe('MCP Streamable HTTP', () => {
  let app: INestApplication;
  let adapter: MCPAdapter;
  const getCountry = jest
    .fn<CountriesService['getCountry']>()
    .mockResolvedValue({
      countries: [
        {
          name: 'Japan',
          countryCode: 'JP',
          capital: 'Tokyo',
          region: 'Asia',
          population: 125836021,
          currencies: ['JPY'],
        },
      ],
      sources: [],
    });
  const getHolidays = jest
    .fn<HolidaysService['getHolidays']>()
    .mockResolvedValue({
      countryCode: 'JP',
      year: 2027,
      holidays: [],
      sources: [],
    });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [McpController],
      providers: [
        McpService,
        { provide: CountriesService, useValue: { getCountry } },
        { provide: HolidaysService, useValue: { getHolidays } },
      ],
    }).compile();
    app = module.createNestApplication(new NodeAdapter());
    await app.listen(0, '127.0.0.1');
    adapter = new MCPAdapter({
      prefixToolNameWithServerName: false,
      servers: {
        publicApis: { url: `${await app.getUrl()}/mcp`, transport: 'http' },
      },
    });
  });

  afterAll(async () => {
    await adapter?.close();
    await app?.close();
  });

  it('discovers and executes both tools concurrently through LangChain', async () => {
    const tools = await adapter.listTools();
    expect(tools.map(({ name }) => name).sort()).toEqual([
      'get_country',
      'get_public_holidays',
    ]);
    const country = tools.find(({ name }) => name === 'get_country')!;
    const holiday = tools.find(({ name }) => name === 'get_public_holidays')!;
    await Promise.all([
      country.invoke({ name: 'Japan' }),
      holiday.invoke({ countryCode: 'JP', year: 2027 }),
    ]);
    expect(getCountry).toHaveBeenCalledWith({ name: 'Japan' });
    expect(getHolidays).toHaveBeenCalledWith({ countryCode: 'JP', year: 2027 });
  });

  it('rejects an unsafe Origin', async () => {
    await request(app.getHttpServer())
      .post('/mcp')
      .set('Origin', 'https://external.example')
      .send({})
      .expect(403);
  });

  it('returns an SSE response for tool listing', async () => {
    await request(app.getHttpServer())
      .post('/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
      .expect(200)
      .expect('Content-Type', /text\/event-stream/)
      .expect(({ text }) => expect(text).toContain('get_country'));
  });

  it('reports provider failure through MCP', async () => {
    getCountry.mockRejectedValueOnce(
      new HttpClientError('timeout', 'Provider request timed out.'),
    );
    const tool = (await adapter.listTools()).find(
      ({ name }) => name === 'get_country',
    )!;
    await expect(tool.invoke({ name: 'Japan' })).rejects.toThrow('timed out');
    getCountry.mockRejectedValueOnce(
      new HttpClientError('timeout', 'Provider request timed out.'),
    );
    const result = await tool.invoke({
      type: 'tool_call',
      id: 'country-error',
      name: 'get_country',
      args: { name: 'Japan' },
    });
    expect(result).toMatchObject({ status: 'error' });
  });

  it('rejects invalid holiday tool arguments', async () => {
    const tool = (await adapter.listTools()).find(
      ({ name }) => name === 'get_public_holidays',
    )!;
    await expect(
      tool.invoke({ countryCode: 'JPN', year: 2027 }),
    ).rejects.toThrow();
  });
});
