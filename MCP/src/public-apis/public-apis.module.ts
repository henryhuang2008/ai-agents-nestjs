import { Module } from '@nestjs/common';
import { HttpClientModule } from '../common/http-client/http-client.module.js';
import { CountriesService } from './countries.service.js';
import { HolidaysService } from './holidays.service.js';

@Module({
  imports: [HttpClientModule],
  providers: [CountriesService, HolidaysService],
  exports: [CountriesService, HolidaysService],
})
export class PublicApisModule {}
