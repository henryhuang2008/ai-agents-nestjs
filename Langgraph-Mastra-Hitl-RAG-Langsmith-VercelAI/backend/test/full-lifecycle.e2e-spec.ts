import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NodeAdapter } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { Role } from "@prisma/client";
import { createPrismaClient, EMBEDDING_DIMENSIONS, QwenEmbeddings } from "@copilot/shared";
import { hash } from "bcryptjs";
import request from "supertest";
import { IngestionDatabaseService } from "../../ingestion/src/database/ingestion-database.service";
import { EmbeddingProviderService } from "../../ingestion/src/embeddings/embedding-provider.service";
import { SourceLoaderService } from "../../ingestion/src/loaders/source-loader.service";
import { IngestionTelemetryService } from "../../ingestion/src/observability/ingestion-telemetry.service";
import { IngestionWorkflowService } from "../../ingestion/src/workflows/ingestion-workflow.service";
import { GraphCheckpointService } from "../src/investigations/graph-checkpoint.service";
import { PublicIntelService, type PublicEvidence } from "../src/investigations/public-intel";
import { DeepSeekService } from "../src/llm/deepseek.service";
import { QwenEmbeddingService } from "../src/retrieval/qwen-embedding.service";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const databaseSuite = testDatabaseUrl ? describe : describe.skip;

databaseSuite("fixture ingestion to approved remediation", () => {
  const prisma = createPrismaClient(testDatabaseUrl!);
  const suffix = randomUUID();
  const externalId = `stage8-${suffix}.md`;
  const emails = {
    analyst: `stage8-analyst-${suffix}@example.local`,
    reviewer: `stage8-reviewer-${suffix}@example.local`,
  };
  const vector = [1, ...Array(EMBEDDING_DIMENSIONS - 1).fill(0)] as number[];
  let app: INestApplication;
  let sourceId: string;
  let createdSource = false;
  let assetId: string;
  let investigationId: string;
  let threadId: string;
  let evidenceId: string;
  let analystToken: string;
  let reviewerToken: string;
  let modelCalls = 0;
  let embeddingCalls = 0;
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const previousJwtSecret = process.env.JWT_SECRET;

  beforeAll(async () => {
    const existingSource = await prisma.source.findUnique({ where: { name: "file" } });
    const source = existingSource ?? await prisma.source.create({ data: { name: "file" } });
    sourceId = source.id;
    createdSource = !existingSource;
    const documentText = await readFile(resolve("sample-data/log4j-runbook.md"), "utf8");
    const loader = { load: async () => ({
      documents: [{ externalId, title: "Stage 8 Log4j runbook", pages: [{ text: documentText }] }],
      cursor: null, complete: true,
    }) } as unknown as SourceLoaderService;
    const embeddings = { create: () => new QwenEmbeddings({
      apiKey: "scripted", baseUrl: "https://example.local", model: "text-embedding-v4", dimensions: EMBEDDING_DIMENSIONS,
    }, {
      embedDocuments: async (texts) => {
        embeddingCalls += 1;
        return texts.map(() => vector);
      },
      embedQuery: async () => vector,
    }) } as EmbeddingProviderService;
    const workflow = new IngestionWorkflowService(
      { client: prisma } as IngestionDatabaseService,
      loader, embeddings,
      { run: async (_name: string, _metadata: unknown, operation: () => Promise<unknown>) => operation() } as IngestionTelemetryService,
    );
    const summary = await workflow.run({
      sourceId, cursor: null, payload: { source: "file", filePath: "fixture", externalId },
    });
    expect(summary).toMatchObject({ inserted: 1, failed: 0 });
    const document = await prisma.document.findUniqueOrThrow({
      where: { sourceId_externalId: { sourceId, externalId } },
      include: { versions: { include: { chunks: true } } },
    });
    expect(document.versions[0].status).toBe("ACTIVE");
    evidenceId = document.versions[0].chunks[0].id;

    const asset = await prisma.asset.create({ data: {
      name: `stage8-prod-${suffix}`, environment: "PRODUCTION", criticality: "HIGH",
      software: { create: [{ name: "log4j-core", version: "2.14.1", ecosystem: "maven" }] },
    } });
    assetId = asset.id;
    await prisma.user.createMany({ data: [
      { email: emails.analyst, role: Role.ANALYST, passwordHash: await hash("fixture-password", 4) },
      { email: emails.reviewer, role: Role.REVIEWER, passwordHash: await hash("fixture-password", 4) },
    ] });
    process.env.DATABASE_URL = testDatabaseUrl!;
    process.env.JWT_SECRET = "stage-eight-test-secret-with-more-than-32-characters";
    const { AppModule } = await import("../src/app.module");
    const evidence = (sourceName: PublicEvidence["source"]): PublicEvidence => ({
      id: `${sourceName}:stage8`, source: sourceName,
      status: sourceName === "nvd" || sourceName === "cisa-kev" ? "found" : "missing",
      url: `https://${sourceName}.example.local`, fetchedAt: new Date().toISOString(),
      publishedAt: "2021-12-10T00:00:00Z",
      ...(sourceName === "nvd" ? {
        cvss: 10, packages: [{ name: "log4j-core", ecosystem: "maven", range: "< 2.17.1", fixedVersion: "2.17.1" }],
      } : {}),
      ...(sourceName === "cisa-kev" ? { knownExploited: true } : {}),
    });
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(QwenEmbeddingService).useValue({ embedQuery: async () => vector })
      .overrideProvider(PublicIntelService).useValue({
        nvd: async () => evidence("nvd"), cisa: async () => evidence("cisa-kev"),
        epss: async () => evidence("epss"), github: async () => evidence("github"),
      })
      .overrideProvider(DeepSeekService).useValue({ generateDraft: async () => {
        modelCalls += 1;
        return {
          cveId: "CVE-2021-44228", summary: "Upgrade affected production Log4j and verify the rollout",
          priority: "CRITICAL", affectedAssetIds: [assetId],
          actions: ["Upgrade log4j-core to 2.17.1 or later"], citations: [evidenceId, "nvd:stage8"],
        };
      } })
      .compile();
    app = module.createNestApplication(new NodeAdapter());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    const login = async (email: string) => (await request(app.getHttpServer())
      .post("/auth/login").send({ email, password: "fixture-password" }).expect(200)).body.accessToken as string;
    analystToken = await login(emails.analyst);
    reviewerToken = await login(emails.reviewer);
  }, 45_000);

  afterAll(async () => {
    if (app && threadId) await app.get(GraphCheckpointService).saver.deleteThread(threadId);
    if (investigationId) {
      await prisma.remediationTask.deleteMany({ where: { investigationId } });
      await prisma.auditEvent.deleteMany({ where: { investigationId } });
      await prisma.approvalDecision.deleteMany({ where: { proposal: { investigationId } } });
      await prisma.remediationProposal.deleteMany({ where: { investigationId } });
      await prisma.investigation.delete({ where: { id: investigationId } });
    }
    if (assetId) await prisma.asset.delete({ where: { id: assetId } });
    if (sourceId) await prisma.document.deleteMany({ where: { sourceId, externalId } });
    if (createdSource) await prisma.source.delete({ where: { id: sourceId } });
    await prisma.user.deleteMany({ where: { email: { in: Object.values(emails) } } });
    await app?.close();
    await prisma.$disconnect();
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousJwtSecret;
  }, 30_000);

  it("retrieves the indexed runbook and approves one cited proposal", async () => {
    const search = await request(app.getHttpServer()).post("/knowledge/search")
      .set("Authorization", `Bearer ${analystToken}`)
      .send({ query: "CVE-2021-44228 Log4j remediation", source: "file", limit: 5 }).expect(200);
    expect(search.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: evidenceId })]));
    const created = await request(app.getHttpServer()).post("/investigations")
      .set("Authorization", `Bearer ${analystToken}`)
      .send({ cveId: "CVE-2021-44228" }).expect(201);
    investigationId = created.body.id as string;
    threadId = created.body.threadId as string;
    expect(created.body).toMatchObject({
      status: "AWAITING_REVIEW", proposal: { version: 1, content: { priority: "CRITICAL" } },
    });
    expect(created.body.proposal.content.citations).toContain(evidenceId);
    expect(await prisma.remediationTask.count({ where: { investigationId } })).toBe(0);
    await request(app.getHttpServer()).post(`/investigations/${investigationId}/decisions`)
      .set("Authorization", `Bearer ${analystToken}`)
      .send({ action: "APPROVE", proposalVersion: 1 }).expect(403);
    const approved = await request(app.getHttpServer()).post(`/investigations/${investigationId}/decisions`)
      .set("Authorization", `Bearer ${reviewerToken}`)
      .send({ action: "APPROVE", proposalVersion: 1 }).expect(201);
    expect(approved.body.status).toBe("APPROVED");
    expect(await prisma.remediationTask.count({ where: { investigationId } })).toBe(1);
    expect(await prisma.auditEvent.count({ where: { investigationId, type: "PROPOSAL_APPROVE" } })).toBe(1);
    expect(modelCalls).toBe(1);
    expect(embeddingCalls).toBeGreaterThan(0);
  }, 60_000);
});
