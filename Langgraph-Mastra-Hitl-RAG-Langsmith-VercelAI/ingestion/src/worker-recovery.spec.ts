import { randomUUID } from "node:crypto";
import { Queue, QueueEvents, Worker } from "bullmq";
import { createPrismaClient, INGESTION_JOB_NAME } from "@copilot/shared";
import { IngestionDatabaseService } from "./database/ingestion-database.service";
import { IngestionProcessor } from "./ingestion.processor";
import { IngestionWorkflowService } from "./workflows/ingestion-workflow.service";

const databaseUrl = process.env.TEST_DATABASE_URL;
const databaseSuite = databaseUrl ? describe : describe.skip;

databaseSuite("independent ingestion worker recovery", () => {
  const prisma = createPrismaClient(databaseUrl!);
  const queueName = `ingestion-recovery-${randomUUID()}`;
  const connection = { host: "127.0.0.1", port: 6379, db: 2 };
  let queue: Queue;
  let events: QueueEvents;
  let firstWorker: Worker;
  let resumedWorker: Worker;
  let sourceId: string;
  let jobId: string;
  let createdSource = false;
  let attempts = 0;

  beforeAll(async () => {
    const existing = await prisma.source.findUnique({ where: { name: "file" } });
    const source = existing ?? await prisma.source.create({ data: { name: "file" } });
    createdSource = !existing;
    sourceId = source.id;
    const record = await prisma.ingestionJob.create({ data: { sourceId, trigger: "manual" } });
    jobId = record.id;
    queue = new Queue(queueName, { connection });
    events = new QueueEvents(queueName, { connection });
    await events.waitUntilReady();
  });

  afterAll(async () => {
    await firstWorker?.close();
    await resumedWorker?.close();
    await events?.close();
    if (queue) {
      await queue.obliterate({ force: true });
      await queue.close();
    }
    if (jobId) await prisma.ingestionJob.delete({ where: { id: jobId } });
    if (createdSource) await prisma.source.delete({ where: { id: sourceId } });
    await prisma.$disconnect();
  });

  it("retries after a worker restart and completes the same durable job", async () => {
    const workflow = {
      run: async () => {
        attempts += 1;
        return attempts === 1
          ? { fetched: 1, inserted: 0, updated: 0, skipped: 0, failed: 1, errors: ["temporary embedding failure"] }
          : { fetched: 1, inserted: 1, updated: 0, skipped: 0, failed: 0, errors: [] };
      },
    } as unknown as IngestionWorkflowService;
    const processor = new IngestionProcessor({ client: prisma } as IngestionDatabaseService, workflow);
    const job = await queue.add(INGESTION_JOB_NAME, {
      source: "file", filePath: "unused", jobId,
    }, { jobId, attempts: 2, backoff: { type: "fixed", delay: 1_500 } });
    const failedAttempt = new Promise<void>((resolve) => {
      firstWorker = new Worker(queueName, (work) => processor.process(work), { connection });
      firstWorker.once("failed", () => resolve());
    });
    await failedAttempt;
    await firstWorker.close();
    expect((await prisma.ingestionJob.findUniqueOrThrow({ where: { id: jobId } })).status).toBe("FAILED");
    resumedWorker = new Worker(queueName, (work) => processor.process(work), { connection });
    await job.waitUntilFinished(events, 15_000);
    const stored = await prisma.ingestionJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(stored).toMatchObject({ status: "COMPLETED", inserted: 1, failed: 0, error: null });
    expect(attempts).toBe(2);
    expect((await queue.getJob(jobId))?.attemptsMade).toBe(2);
  }, 30_000);
});
