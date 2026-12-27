import { HttpModule } from '@nestjs/axios';
import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Environment } from '../config/environment';
import { PublicApiCacheService } from './public-api-cache.service';
import { PublicApiHttpService } from './public-api-http.service';

@Module({
  imports: [
    CacheModule.register({ max: 1_000 }),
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
  providers: [PublicApiHttpService, PublicApiCacheService],
  exports: [PublicApiHttpService, PublicApiCacheService],
})
export class PublicApiModule {}
