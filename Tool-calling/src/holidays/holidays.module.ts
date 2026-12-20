import { Module } from '@nestjs/common';
import { PublicApiModule } from '../public-api/public-api.module';
import { HolidaysService } from './holidays.service';

@Module({
  imports: [PublicApiModule],
  providers: [HolidaysService],
  exports: [HolidaysService],
})
export class HolidaysModule {}
