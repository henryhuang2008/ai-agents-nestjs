import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NodeAdapter } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { Role } from "@prisma/client";
import { createPrismaClient } from "@copilot/shared";
import { hash } from "bcryptjs";
import { Queue } from "bullmq";
import request from "supertest";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const databaseSuite = testDatabaseUrl ? describe : describe.skip;

databaseSuite("ingestion REST API", () => {
  const prisma = createPrismaClient(testDatabaseUrl!);
  const email = `ingestion-${randomUUID()}@example.local`;
  const jobIds: string[] = [];
  const queue = new Queue("document-ingestion", {
    connection: { host: "localhost", port: 6379, db: 1 },
  });
  let directory: string;
  let app: INestApplication;
  let token: string;
  const previousRedisUrl = process.env.REDIS_URL;
  const previousStorageDir = process.env.DOCUMENT_STORAGE_DIR;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "ingestion-api-"));
    process.env.DATABASE_URL = testDatabaseUrl!;
    process.env.REDIS_URL = "redis://localhost:6379/1";
    process.env.DOCUMENT_STORAGE_DIR = directory;
    process.env.JWT_SECRET = "stage-three-test-secret-with-more-than-32-characters";
    const { AppModule } = await import("../src/app.module");
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication(new NodeAdapter());
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }));
    await app.init();
    await prisma.user.create({
      data: { email, role: Role.ANALYST, passwordHash: await hash("fixture-password", 4) },
    });
    const login = await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email, password: "fixture-password" })
      .expect(200);
    token = login.body.accessToken as string;
  }, 30_000);

  afterAll(async () => {
    for (const id of jobIds) {
      const job = await queue.getJob(id);
      await job?.remove();
    }
    await queue.close();
    await prisma.ingestionJob.deleteMany({ where: { id: { in: jobIds } } });
    await prisma.source.deleteMany({ where: { name: { in: ["nvd", "file"] } } });
    await prisma.user.deleteMany({ where: { email } });
    await app?.close();
    if (directory) {
      await rm(resolve(directory), { recursive: true, force: true });
    }
    await prisma.$disconnect();
    if (previousRedisUrl === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = previousRedisUrl;
    }
    if (previousStorageDir === undefined) {
      delete process.env.DOCUMENT_STORAGE_DIR;
    } else {
      process.env.DOCUMENT_STORAGE_DIR = previousStorageDir;
    }
  }, 30_000);

  it("queues public synchronization and exposes job status", async () => {
    await request(app.getHttpServer())
      .post("/ingestion/jobs")
      .send({ source: "nvd" })
      .expect(401);
    await request(app.getHttpServer())
      .post("/ingestion/jobs")
      .set("Authorization", `Bearer ${token}`)
      .send({ source: "unknown" })
      .expect(400);

    const created = await request(app.getHttpServer())
      .post("/ingestion/jobs")
      .set("Authorization", `Bearer ${token}`)
      .send({ source: "nvd", limit: 1 })
      .expect(202);
    jobIds.push(created.body.id as string);
    const queued = await queue.getJob(created.body.id as string);
    expect(queued?.data).toMatchObject({ source: "nvd", limit: 1 });
    const status = await request(app.getHttpServer())
      .get(`/ingestion/jobs/${created.body.id}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(status.body.status).toBe("QUEUED");
  });

  it("stores uploaded bytes and queues a file reference", async () => {
    const content = "# Internal policy\nPatch affected assets.";
    const created = await request(app.getHttpServer())
      .post("/documents")
      .set("Authorization", `Bearer ${token}`)
      .send({
        filename: "policy.md",
        contentBase64: Buffer.from(content).toString("base64"),
      })
      .expect(202);
    jobIds.push(created.body.jobId as string);
    const queued = await queue.getJob(created.body.jobId as string);
    expect(queued?.data).toMatchObject({ source: "file", externalId: "policy.md" });
    expect(await readFile(queued!.data.filePath as string, "utf8")).toBe(content);
    await request(app.getHttpServer())
      .get("/documents")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
  });
});
