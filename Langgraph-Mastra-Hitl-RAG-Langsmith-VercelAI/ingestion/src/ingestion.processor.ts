import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  FOUNDATION_CHECK_JOB_NAME,
  INGESTION_QUEUE_NAME,
  INGESTION_JOB_NAME,
  SCHEDULED_INGESTION_JOB_NAME,
  ingestionJobSchema,
} from "@copilot/shared";
import { IngestionDatabaseService } from "./database/ingestion-database.service";
import { IngestionWorkflowService } from "./workflows/ingestion-workflow.service";

@Processor(INGESTION_QUEUE_NAME, { concurrency: 2 })
export class IngestionProcessor extends WorkerHost {
  constructor(
    private readonly database: IngestionDatabaseService,
    private readonly workflow: IngestionWorkflowService,
  ) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    if (job.name === FOUNDATION_CHECK_JOB_NAME) {
      await job.updateProgress(100);
      return { status: "ready" };
    }
    if (job.name !== INGESTION_JOB_NAME && job.name !== SCHEDULED_INGESTION_JOB_NAME) {
      throw new Error(`Unsupported ingestion job: ${job.name}`);
    }
    const payload = ingestionJobSchema.parse(job.data);
    const source = await this.database.client.source.upsert({
      where: { name: payload.source },
      create: { name: payload.source },
      update: {},
    });
    let jobId = payload.jobId;
    if (!jobId) {
      const record = await this.database.client.ingestionJob.create({
        data: {
          sourceId: source.id,
          queueJobId: job.id,
          trigger: "scheduled",
        },
      });
      jobId = record.id;
      await job.updateData({ ...payload, jobId });
    }
    await this.database.client.ingestionJob.update({
      where: { id: jobId },
      data: { status: "RUNNING", startedAt: new Date(), error: null },
    });
    try {
      const summary = await this.workflow.run(
        { payload: { ...payload, jobId }, sourceId: source.id, cursor: source.cursor },
        async (progress) => job.updateProgress(progress),
      );
      await this.database.client.ingestionJob.update({
        where: { id: jobId },
        data: {
          status: summary.failed > 0 ? "FAILED" : "COMPLETED",
          fetched: summary.fetched,
          inserted: summary.inserted,
          updated: summary.updated,
          skipped: summary.skipped,
          failed: summary.failed,
          error: summary.errors.join("\n") || null,
          finishedAt: new Date(),
        },
      });
      if (summary.failed > 0) {
        throw new Error(`${summary.failed} document(s) failed ingestion`);
      }
      return summary;
    } catch (error) {
      const current = await this.database.client.ingestionJob.findUnique({
        where: { id: jobId },
        select: { error: true },
      });
      await this.database.client.ingestionJob.update({
        where: { id: jobId },
        data: {
          status: "FAILED",
          error: current?.error ?? (error instanceof Error ? error.message : "Unknown ingestion error"),
          finishedAt: new Date(),
        },
      });
      throw error;
    }
  }
}
