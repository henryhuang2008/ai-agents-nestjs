import { PrismaClient } from "@prisma/client";
import {
  INGESTION_JOB_NAME,
  ingestionJobSchema,
  type IngestionJobRequest,
  type IngestionJobPayload,
} from "./ingestion-job";

export interface IngestionQueue {
  add(
    name: string,
    data: IngestionJobPayload,
    options: { jobId: string; attempts: number; backoff: { type: string; delay: number } },
  ): Promise<{ id?: string }>;
}

export async function enqueueIngestion(
  prisma: PrismaClient,
  queue: IngestionQueue,
  request: IngestionJobRequest,
): Promise<{ id: string; queueJobId: string | null }> {
  const input = ingestionJobSchema.parse(request);
  const source = await prisma.source.upsert({
    where: { name: input.source },
    create: { name: input.source },
    update: {},
  });
  const record = await prisma.ingestionJob.create({
    data: {
      sourceId: source.id,
      trigger: "manual",
    },
  });
  try {
    const job = await queue.add(
      INGESTION_JOB_NAME,
      { ...input, jobId: record.id },
      {
        jobId: record.id,
        attempts: 3,
        backoff: { type: "exponential", delay: 2_000 },
      },
    );
    await prisma.ingestionJob.update({
      where: { id: record.id },
      data: { queueJobId: job.id },
    });
    return { id: record.id, queueJobId: job.id ?? null };
  } catch (error) {
    await prisma.ingestionJob.update({
      where: { id: record.id },
      data: { status: "FAILED", error: "Could not enqueue ingestion job", finishedAt: new Date() },
    });
    throw error;
  }
}
