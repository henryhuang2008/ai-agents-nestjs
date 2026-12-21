import { randomUUID } from "node:crypto";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NodeAdapter } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { Role } from "@prisma/client";
import { createPrismaClient, EMBEDDING_DIMENSIONS } from "@copilot/shared";
import { hash } from "bcryptjs";
import request from "supertest";
import { QwenEmbeddingService } from "../src/retrieval/qwen-embedding.service";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const databaseSuite = testDatabaseUrl ? describe : describe.skip;

databaseSuite("knowledge search API", () => {
  const prisma = createPrismaClient(testDatabaseUrl!);
  const suffix = randomUUID();
  const email = `knowledge-${suffix}@example.local`;
  const queryVector = [1, ...Array(EMBEDDING_DIMENSIONS - 1).fill(0)] as number[];
  let app: INestApplication;
  let token: string;
  let sourceId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl!;
    process.env.JWT_SECRET = "stage-four-test-secret-with-more-than-32-characters";
    const { AppModule } = await import("../src/app.module");
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(QwenEmbeddingService)
      .useValue({ embedQuery: async () => queryVector })
      .compile();
    app = module.createNestApplication(new NodeAdapter());
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }));
    await app.init();
    await prisma.user.create({ data: { email, role: Role.ANALYST, passwordHash: await hash("fixture-password", 4) } });
    const source = await prisma.source.create({ data: { name: `knowledge-${suffix}` } });
    sourceId = source.id;
    const document = await prisma.document.create({
      data: { sourceId, externalId: `policy-${suffix}.md`, title: "Stage 4 patch policy" },
    });
    const version = await prisma.documentVersion.create({
      data: { documentId: document.id, version: 1, contentHash: suffix, status: "ACTIVE", publishedAt: new Date() },
    });
    await prisma.$executeRaw`
      INSERT INTO "DocumentChunk" ("id", "versionId", "ordinal", "text", "embedding")
      VALUES (${randomUUID()}, ${version.id}, 0, ${"Prioritize CVE-2021-44228 Log4j patches"}, ${JSON.stringify(queryVector)}::vector)
    `;
    const login = await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email, password: "fixture-password" })
      .expect(200);
    token = login.body.accessToken as string;
  }, 30_000);

  afterAll(async () => {
    if (sourceId) {
      await prisma.document.deleteMany({ where: { sourceId } });
      await prisma.source.delete({ where: { id: sourceId } });
    }
    await prisma.user.deleteMany({ where: { email } });
    await app?.close();
    await prisma.$disconnect();
  }, 30_000);

  it("requires JWT and validates search body", async () => {
    await request(app.getHttpServer())
      .post("/knowledge/search")
      .send({ query: "Log4j" })
      .expect(401);
    await request(app.getHttpServer())
      .post("/knowledge/search")
      .set("Authorization", `Bearer ${token}`)
      .send({ query: "  ", limit: 0 })
      .expect(400);
    await request(app.getHttpServer())
      .post("/knowledge/search")
      .set("Authorization", `Bearer ${token}`)
      .send({ query: "Log4j", source: "other" })
      .expect(400);
  });

  it("returns a published chunk with citation details", async () => {
    const response = await request(app.getHttpServer())
      .post("/knowledge/search")
      .set("Authorization", `Bearer ${token}`)
      .send({ query: "CVE-2021-44228 Log4j", type: "markdown", limit: 5 })
      .expect(200);
    expect(response.body).toEqual(expect.arrayContaining([
      expect.objectContaining({
        title: "Stage 4 patch policy",
        type: "markdown",
        version: 1,
        text: "Prioritize CVE-2021-44228 Log4j patches",
        vectorRank: expect.any(Number),
        keywordRank: expect.any(Number),
      }),
    ]));
  });
});
