import { Injectable, OnApplicationBootstrap } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { ConfigService } from "@nestjs/config";
import { INGESTION_QUEUE_NAME, SCHEDULED_INGESTION_JOB_NAME } from "@copilot/shared";
import { Queue } from "bullmq";

@Injectable()
export class IngestionScheduler implements OnApplicationBootstrap {
  constructor(
    private readonly config: ConfigService,
    @InjectQueue(INGESTION_QUEUE_NAME) private readonly queue: Queue,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get<string>("INGESTION_SCHEDULE_ENABLED") !== "true") {
      return;
    }
    const options = { attempts: 3, backoff: { type: "exponential", delay: 2_000 } };
    await this.queue.upsertJobScheduler(
      "nvd-daily",
      { pattern: "0 2 * * *" },
      { name: SCHEDULED_INGESTION_JOB_NAME, data: { source: "nvd", limit: 20 }, opts: options },
    );
    await this.queue.upsertJobScheduler(
      "cisa-daily",
      { pattern: "0 3 * * *" },
      { name: SCHEDULED_INGESTION_JOB_NAME, data: { source: "cisa-kev", limit: 20 }, opts: options },
    );
  }
}
