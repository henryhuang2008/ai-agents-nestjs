import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnvironment } from './config/environment.js';
import { PublicApisModule } from './public-apis/public-apis.module.js';
import { McpModule } from './mcp/mcp.module.js';
import { ChatModule } from './chat/chat.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    PublicApisModule,
    McpModule,
    ChatModule,
  ],
})
export class AppModule {}
