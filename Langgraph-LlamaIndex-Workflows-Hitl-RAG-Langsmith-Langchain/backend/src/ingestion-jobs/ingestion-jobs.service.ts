import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, NotFoundException } from "@nestjs/common";
import { INGESTION_QUEUE_NAME, enqueueIngestion, type IngestionJobRequest } from "@copilot/shared";
import { Queue } from "bullmq";
import { PrismaService } from "../database/prisma.service";

@Injectable()
export class IngestionJobsService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(INGESTION_QUEUE_NAME) private readonly queue: Queue,
  ) {}

  async enqueue(request: IngestionJobRequest): Promise<{ id: string; queueJobId: string | null; status: string }> {
    const result = await enqueueIngestion(this.prisma, this.queue, request);
    return { ...result, status: "QUEUED" };
  }

  async get(id: string) {
    const job = await this.prisma.ingestionJob.findUnique({
      where: { id },
      select: {
        id: true,
        queueJobId: true,
        status: true,
        fetched: true,
        inserted: true,
        updated: true,
        skipped: true,
        failed: true,
        error: true,
      },
    });
    if (!job) {
      throw new NotFoundException("Ingestion job not found");
    }
    return job;
  }
}
