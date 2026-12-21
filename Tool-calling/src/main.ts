import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NodeAdapter } from '@nestjs/platform-node';
import { AppModule } from './app.module';
import { configureApplication } from './app.setup';
import { Environment } from './config/environment';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, new NodeAdapter());
  const config = app.get(ConfigService<Environment, true>);
  const port = config.get('PORT', { infer: true });
  configureApplication(app);
  app.enableShutdownHooks();
  await app.listen(port);
  Logger.log(`Application running at http://localhost:${port}`, 'Bootstrap');
}

void bootstrap();
