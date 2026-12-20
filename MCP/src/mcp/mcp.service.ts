import { Injectable, Logger } from '@nestjs/common';
import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import {
  CountriesService,
  countryInput,
} from '../public-apis/countries.service.js';
import {
  HolidaysService,
  holidayInput,
} from '../public-apis/holidays.service.js';
import { HttpClientError } from '../common/http-client/http-client.error.js';

@Injectable()
export class McpService {
  private readonly logger = new Logger(McpService.name);

  constructor(
    private readonly countries: CountriesService,
    private readonly holidays: HolidaysService,
  ) {}

  createServer(): McpServer {
    const server = new McpServer({ name: 'public-api-mcp', version: '0.1.0' });
    server.registerTool(
      'get_country',
      {
        description:
          'Look up countries by name to find capital, population, currencies, region and ISO alpha-2 code. Clarify ambiguous matches.',
        inputSchema: countryInput,
        annotations: { readOnlyHint: true, openWorldHint: true },
      },
      (input) => this.execute(() => this.countries.getCountry(input)),
    );
    server.registerTool(
      'get_public_holidays',
      {
        description:
          'Find public holidays in a country for an explicit four-digit year using its ISO alpha-2 country code.',
        inputSchema: holidayInput,
        annotations: { readOnlyHint: true, openWorldHint: true },
      },
      (input) => this.execute(() => this.holidays.getHolidays(input)),
    );
    return server;
  }

  private async execute(
    handler: () => Promise<Record<string, unknown>>,
  ): Promise<CallToolResult> {
    try {
      const result = await handler();
      return {
        structuredContent: result,
        content: [{ type: 'text', text: JSON.stringify(result) }],
      };
    } catch (error) {
      if (error instanceof HttpClientError) {
        return {
          isError: true,
          content: [{ type: 'text', text: error.message }],
        };
      }
      this.logger.error('Unexpected public API tool failure', error);
      return {
        isError: true,
        content: [{ type: 'text', text: 'Public API tool failed.' }],
      };
    }
  }
}
