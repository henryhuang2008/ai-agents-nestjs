import "reflect-metadata";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { BullModule, InjectQueue } from "@nestjs/bullmq";
import { Injectable, Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import {
  FOUNDATION_CHECK_JOB_NAME,
  INGESTION_QUEUE_NAME,
  enqueueIngestion,
  ingestionJobSchema,
  redisConnectionOptions,
  validateInfrastructureEnvironment,
} from "@copilot/shared";
import { Queue } from "bullmq";
import { IngestionDatabaseService } from "./database/ingestion-database.service";

@Injectable()
class IngestCommand {
  constructor(
    @InjectQueue(INGESTION_QUEUE_NAME) private readonly queue: Queue,
    private readonly database: IngestionDatabaseService,
  ) {}

  async submitFoundationCheck(): Promise<string> {
    const job = await this.queue.add(FOUNDATION_CHECK_JOB_NAME, {});
    return job.id ?? "";
  }

  async submit(source: string, filePath?: string, limit?: string): Promise<string> {
    const request = ingestionJobSchema.parse({
      source,
      filePath: filePath ? resolve(__dirname, "../../", filePath) : undefined,
      limit: limit === undefined ? undefined : Number(limit),
    });
    const job = await enqueueIngestion(this.database.client, this.queue, request);
    return job.id;
  }
}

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
  providers: [IngestionDatabaseService, IngestCommand],
})
class IngestCommandModule {}

async function bootstrap(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      check: { type: "boolean" },
      source: { type: "string" },
      path: { type: "string" },
      limit: { type: "string" },
    },
  });
  const app = await NestFactory.createApplicationContext(IngestCommandModule);
  try {
    const ingest = app.get(IngestCommand);
    if (values.check) {
      console.log(await ingest.submitFoundationCheck());
    } else if (values.source) {
      console.log(await ingest.submit(values.source, values.path, values.limit));
    } else {
      throw new Error("Usage: npm run ingest -- --source nvd|cisa-kev|file [--path file] [--limit 20]");
    }
  } finally {
    await app.close();
  }
}

void bootstrap().catch((error: unknown) => {
  console.error("Ingest command failed", error);
  process.exitCode = 1;
});
