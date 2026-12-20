import { Module } from '@nestjs/common';
import { PublicApiModule } from '../public-api/public-api.module';
import { DestinationsService } from './destinations.service';

@Module({
  imports: [PublicApiModule],
  providers: [DestinationsService],
  exports: [DestinationsService],
})
export class DestinationsModule {}
