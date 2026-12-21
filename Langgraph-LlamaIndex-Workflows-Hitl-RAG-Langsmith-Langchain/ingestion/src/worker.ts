import "reflect-metadata";
import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import {
  checkInfrastructure,
  INGESTION_QUEUE_NAME,
  redisConnectionOptions,
  validateInfrastructureEnvironment,
} from "@copilot/shared";
import { IngestionDatabaseService } from "./database/ingestion-database.service";
import { EmbeddingProviderService } from "./embeddings/embedding-provider.service";
import { IngestionScheduler } from "./ingestion-scheduler.service";
import { CisaLoader } from "./loaders/cisa.loader";
import { FileLoader } from "./loaders/file.loader";
import { NvdLoader } from "./loaders/nvd.loader";
import { SourceLoaderService } from "./loaders/source-loader.service";
import { IngestionWorkflowService } from "./workflows/ingestion-workflow.service";
import { IngestionTelemetryService } from "./observability/ingestion-telemetry.service";
import { IngestionProcessor } from "./ingestion.processor";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../.env", ".env"],
      validate: validateInfrastructureEnvironment,
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: redisConnectionOptions(config.getOrThrow<string>("REDIS_URL")),
      }),
    }),
    BullModule.registerQueue({ name: INGESTION_QUEUE_NAME }),
  ],
  providers: [
    IngestionDatabaseService,
    NvdLoader,
    CisaLoader,
    FileLoader,
    SourceLoaderService,
    EmbeddingProviderService,
    IngestionTelemetryService,
    IngestionWorkflowService,
    IngestionProcessor,
    IngestionScheduler,
  ],
})
class IngestionWorkerModule {}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(IngestionWorkerModule);
  app.enableShutdownHooks();
  const config = app.get(ConfigService);
  try {
    await checkInfrastructure(
      config.getOrThrow<string>("DATABASE_URL"),
      config.getOrThrow<string>("REDIS_URL"),
    );
  } catch (error) {
    await app.close();
    throw error;
  }
}

void bootstrap().catch((error: unknown) => {
  console.error("Ingestion worker failed to start", error);
  process.exitCode = 1;
});
