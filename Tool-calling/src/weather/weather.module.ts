import { Module } from '@nestjs/common';
import { PublicApiModule } from '../public-api/public-api.module';
import { WeatherService } from './weather.service';

@Module({
  imports: [PublicApiModule],
  providers: [WeatherService],
  exports: [WeatherService],
})
export class WeatherModule {}
