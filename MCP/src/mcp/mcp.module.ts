import { Module } from '@nestjs/common';
import { PublicApisModule } from '../public-apis/public-apis.module.js';
import { McpController } from './mcp.controller.js';
import { McpService } from './mcp.service.js';

@Module({
  imports: [PublicApisModule],
  controllers: [McpController],
  providers: [McpService],
})
export class McpModule {}
