import { All, Controller, Req, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  NodeStreamableHTTPServerTransport,
  localhostHostValidation,
  localhostOriginValidation,
} from '@modelcontextprotocol/node';
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node';
import { Public } from '../common/decorators/public.decorator.js';
import { McpService } from './mcp.service.js';

@ApiTags('mcp')
@Public()
@Controller('mcp')
export class McpController {
  private readonly validateHost = localhostHostValidation();
  private readonly validateOrigin = localhostOriginValidation();

  constructor(private readonly mcp: McpService) {}

  @All()
  @ApiOperation({ summary: 'MCP Streamable HTTP transport' })
  @ApiOkResponse({ description: 'MCP JSON-RPC or SSE response' })
  @ApiBadRequestResponse({ description: 'Invalid MCP request' })
  async handle(
    @Req() request: NodeRequest,
    @Res() response: NodeResponse,
  ): Promise<void> {
    if (
      !this.validateHost(request, response) ||
      !this.validateOrigin(request, response)
    )
      return;
    const server = this.mcp.createServer();
    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: false,
    });
    response.once('close', () => {
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(request, response, request.body as unknown);
    } catch (error) {
      await server.close();
      throw error;
    }
  }
}
