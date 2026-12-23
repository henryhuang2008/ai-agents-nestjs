import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AssistantModule } from './assistant/assistant.module';
import { AuthModule } from './auth/auth.module';
import { validateEnvironment } from './config/environment';
import { ConversationsModule } from './conversations/conversations.module';
import { DestinationsModule } from './destinations/destinations.module';
import { ExchangeRatesModule } from './exchange-rates/exchange-rates.module';
import { ExpensesModule } from './expenses/expenses.module';
import { HolidaysModule } from './holidays/holidays.module';
import { LogMiddleware } from './common/middleware/log.middleware';
import { PrismaModule } from './prisma/prisma.module';
import { TripsModule } from './trips/trips.module';
import { WeatherModule } from './weather/weather.module';

@Module({
  controllers: [AppController],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnvironment,
    }),
    PrismaModule,
    AuthModule,
    DestinationsModule,
    WeatherModule,
    HolidaysModule,
    ExchangeRatesModule,
    TripsModule,
    ExpensesModule,
    ConversationsModule,
    AssistantModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(LogMiddleware).forRoutes('*');
  }
}
