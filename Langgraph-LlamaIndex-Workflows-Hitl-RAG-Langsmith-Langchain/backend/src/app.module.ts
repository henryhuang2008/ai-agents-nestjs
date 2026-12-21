import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { ConfigModule, ConfigService } from "@nestjs/config";
import {
  redisConnectionOptions,
} from "@copilot/shared";
import { validateBackendEnvironment } from "./config/validate-environment";
import { HealthController } from "./health/health.controller";
import { HealthService } from "./health/health.service";
import { PrismaModule } from "./database/prisma.module";
import { AuthModule } from "./auth/auth.module";
import { AssetsModule } from "./assets/assets.module";
import { LlmModule } from "./llm/llm.module";
import { EmbeddingsModule } from "./retrieval/embeddings.module";
import { QueueModule } from "./queue/queue.module";
import { IngestionJobsModule } from "./ingestion-jobs/ingestion-jobs.module";
import { DocumentsModule } from "./documents/documents.module";
import { KnowledgeModule } from "./knowledge/knowledge.module";
import { InvestigationsModule } from "./investigations/investigations.module";
import { RemediationTasksModule } from "./remediation-tasks/remediation-tasks.module";
import { ObservabilityModule } from "./observability/observability.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../.env", ".env"],
      validate: validateBackendEnvironment,
    }),
    PrismaModule,
    ObservabilityModule,
    AuthModule,
    AssetsModule,
    LlmModule,
    EmbeddingsModule,
    QueueModule,
    IngestionJobsModule,
    DocumentsModule,
    KnowledgeModule,
    InvestigationsModule,
    RemediationTasksModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: redisConnectionOptions(config.getOrThrow<string>("REDIS_URL")),
      }),
    }),
  ],
  controllers: [HealthController],
  providers: [HealthService],
})
export class AppModule {}
