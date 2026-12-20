import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module';
import { DestinationsModule } from '../destinations/destinations.module';
import { ExchangeRatesModule } from '../exchange-rates/exchange-rates.module';
import { ExpensesModule } from '../expenses/expenses.module';
import { HolidaysModule } from '../holidays/holidays.module';
import { TripsModule } from '../trips/trips.module';
import { WeatherModule } from '../weather/weather.module';
import { AssistantController } from './assistant.controller';
import { AssistantModelService } from './model/assistant-model.service';
import { AssistantToolsService } from './tools/assistant-tools.service';
import { AssistantService } from './assistant.service';

@Module({
  imports: [
    ConversationsModule,
    DestinationsModule,
    ExchangeRatesModule,
    ExpensesModule,
    HolidaysModule,
    TripsModule,
    WeatherModule,
  ],
  controllers: [AssistantController],
  providers: [AssistantService, AssistantModelService, AssistantToolsService],
})
export class AssistantModule {}
