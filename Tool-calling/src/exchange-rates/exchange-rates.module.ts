import { Module } from '@nestjs/common';
import { PublicApiModule } from '../public-api/public-api.module';
import { ExchangeRatesService } from './exchange-rates.service';

@Module({
  imports: [PublicApiModule],
  providers: [ExchangeRatesService],
  exports: [ExchangeRatesService],
})
export class ExchangeRatesModule {}
