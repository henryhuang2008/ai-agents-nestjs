import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment';
import { PublicApiHttpService } from './public-api-http.service';

@Module({
  imports: [
    HttpModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<Environment, true>) => ({
        timeout: config.get('HTTP_TIMEOUT_MS', { infer: true }),
        maxRedirects: 0,
        maxContentLength: 2 * 1024 * 1024,
      }),
    }),
  ],
  providers: [PublicApiHttpService],
  exports: [PublicApiHttpService],
})
export class PublicApiModule {}
