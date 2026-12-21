import { randomUUID } from "node:crypto";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NodeAdapter } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { Role } from "@prisma/client";
import { createPrismaClient } from "@copilot/shared";
import { hash } from "bcryptjs";
import request from "supertest";
import { GraphCheckpointService } from "../src/investigations/graph-checkpoint.service";
import { InventoryToolService, KnowledgeToolService } from "../src/investigations/investigation-tools.service";
import { PublicIntelService } from "../src/investigations/public-intel";
import { DeepSeekService } from "../src/llm/deepseek.service";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const databaseSuite = testDatabaseUrl ? describe : describe.skip;

databaseSuite("investigation review lifecycle", () => {
  const prisma = createPrismaClient(testDatabaseUrl!);
  const suffix = randomUUID();
  const emails = {
    analyst: `analyst-investigation-${suffix}@example.local`,
    reviewer: `reviewer-investigation-${suffix}@example.local`,
  };
  const createdIds: string[] = [];
  const threadIds: string[] = [];
  let app: INestApplication;
  let analystToken: string;
  let reviewerToken: string;
  let modelCalls = 0;
  const prompts: string[] = [];

  async function startApp(): Promise<INestApplication> {
    process.env.DATABASE_URL = testDatabaseUrl!;
    process.env.JWT_SECRET = "stage-six-test-secret-with-more-than-32-characters";
    const { AppModule } = await import("../src/app.module");
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PublicIntelService)
      .useValue({
        nvd: async () => ({
          id: "nvd:fixture", source: "nvd", status: "found", url: "https://nvd.test",
          fetchedAt: new Date().toISOString(), publishedAt: "2021-12-10T00:00:00Z",
          cvss: 10,
          packages: [{ name: "log4j-core", ecosystem: "maven", range: "< 2.17.1", fixedVersion: "2.17.1" }],
        }),
        cisa: async () => ({ id: "cisa:fixture", source: "cisa-kev", status: "missing", url: "https://cisa.test", fetchedAt: new Date().toISOString(), publishedAt: null }),
        epss: async () => ({ id: "epss:fixture", source: "epss", status: "missing", url: "https://epss.test", fetchedAt: new Date().toISOString(), publishedAt: null }),
        github: async () => ({ id: "github:fixture", source: "github", status: "missing", url: "https://github.test", fetchedAt: new Date().toISOString(), publishedAt: null }),
      })
      .overrideProvider(InventoryToolService)
      .useValue({ list: async () => [{
        id: "asset-1", name: "production API", environment: "PRODUCTION", criticality: "HIGH",
        software: [{ name: "log4j-core", version: "2.14.1", ecosystem: "maven" }],
      }] })
      .overrideProvider(KnowledgeToolService)
      .useValue({ find: async () => [] })
      .overrideProvider(DeepSeekService)
      .useValue({ generateDraft: async (prompt: string) => {
        modelCalls += 1;
        prompts.push(prompt);
        return {
          cveId: "CVE-2021-44228",
          summary: `Patch production Log4j, revision ${modelCalls}`,
          priority: "HIGH",
          affectedAssetIds: ["asset-1"],
          actions: ["Upgrade log4j-core"],
          citations: ["nvd:fixture"],
        };
      } })
      .compile();
    const application = module.createNestApplication(new NodeAdapter());
    application.useGlobalPipes(new ValidationPipe({
      whitelist: true, forbidNonWhitelisted: true, transform: true,
    }));
    await application.init();
    return application;
  }

  async function login(email: string): Promise<string> {
    const result = await request(app.getHttpServer()).post("/auth/login")
      .send({ email, password: "fixture-password" }).expect(200);
    return result.body.accessToken as string;
  }

  async function createInvestigation() {
    const result = await request(app.getHttpServer()).post("/investigations")
      .set("Authorization", `Bearer ${analystToken}`)
      .send({ cveId: "CVE-2021-44228" }).expect(201);
    createdIds.push(result.body.id as string);
    threadIds.push(result.body.threadId as string);
    return result.body;
  }

  function decide(id: string, token: string, action: string, proposalVersion: number, comment?: string) {
    return request(app.getHttpServer()).post(`/investigations/${id}/decisions`)
      .set("Authorization", `Bearer ${token}`)
      .send({ action, proposalVersion, comment });
  }

  beforeAll(async () => {
    app = await startApp();
    const passwordHash = await hash("fixture-password", 4);
    await prisma.user.createMany({ data: [
      { email: emails.analyst, role: Role.ANALYST, passwordHash },
      { email: emails.reviewer, role: Role.REVIEWER, passwordHash },
    ] });
    analystToken = await login(emails.analyst);
    reviewerToken = await login(emails.reviewer);
  }, 30_000);

  afterAll(async () => {
    if (app) {
      const checkpoint = app.get(GraphCheckpointService);
      for (const threadId of threadIds) await checkpoint.saver.deleteThread(threadId);
    }
    await prisma.remediationTask.deleteMany({ where: { investigationId: { in: createdIds } } });
    await prisma.auditEvent.deleteMany({ where: { investigationId: { in: createdIds } } });
    await prisma.approvalDecision.deleteMany({ where: { proposal: { investigationId: { in: createdIds } } } });
    await prisma.remediationProposal.deleteMany({ where: { investigationId: { in: createdIds } } });
    await prisma.investigation.deleteMany({ where: { id: { in: createdIds } } });
    await prisma.user.deleteMany({ where: { email: { in: Object.values(emails) } } });
    await app?.close();
    await prisma.$disconnect();
  }, 30_000);

  it("authenticates, validates and pauses with a persisted proposal", async () => {
    await request(app.getHttpServer()).post("/investigations")
      .send({ cveId: "CVE-2021-44228" }).expect(401);
    await request(app.getHttpServer()).post("/investigations")
      .set("Authorization", `Bearer ${analystToken}`)
      .send({ cveId: "invalid" }).expect(400);
    const created = await createInvestigation();
    expect(created).toMatchObject({
      status: "AWAITING_REVIEW",
      proposal: { version: 1, content: { citations: ["nvd:fixture"] } },
    });
    expect(await prisma.remediationProposal.count({ where: { investigationId: created.id as string } })).toBe(1);
    expect(await app.get(GraphCheckpointService).saver.getTuple({ configurable: { thread_id: created.threadId as string } })).toBeTruthy();
    await decide(created.id as string, analystToken, "APPROVE", 1).expect(403);
    await decide(created.id as string, reviewerToken, "REJECT", 1).expect(400);
  }, 60_000);

  it("approves once and records the task and audit event", async () => {
    const created = await createInvestigation();
    const approved = await decide(created.id as string, reviewerToken, "APPROVE", 1).expect(201);
    expect(approved.body.status).toBe("APPROVED");
    expect(await prisma.remediationTask.count({ where: { investigationId: created.id as string } })).toBe(1);
    await decide(created.id as string, reviewerToken, "APPROVE", 1).expect(409);
    const audit = await request(app.getHttpServer()).get(`/investigations/${created.id}/audit-events`)
      .set("Authorization", `Bearer ${analystToken}`).expect(200);
    expect(audit.body).toMatchObject([{ type: "PROPOSAL_APPROVE", details: { proposalVersion: 1 } }]);
    const tasks = await request(app.getHttpServer()).get("/remediation-tasks")
      .set("Authorization", `Bearer ${analystToken}`).expect(200);
    expect(tasks.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ investigationId: created.id, proposal: expect.objectContaining({ actions: ["Upgrade log4j-core"] }) }),
    ]));
  }, 60_000);

  it("revises with feedback and rejects a stale proposal version", async () => {
    const created = await createInvestigation();
    const revised = await decide(created.id as string, reviewerToken, "REVISE", 1, "Add a rollback step").expect(201);
    expect(revised.body).toMatchObject({ status: "AWAITING_REVIEW", proposal: { version: 2 } });
    expect(prompts.at(-1)).toContain("Reviewer feedback for revision: Add a rollback step");
    await decide(created.id as string, reviewerToken, "APPROVE", 1).expect(409);
    await decide(created.id as string, reviewerToken, "APPROVE", 2).expect(201);
    expect(await prisma.remediationTask.count({ where: { investigationId: created.id as string } })).toBe(1);
    expect(await prisma.auditEvent.count({ where: { investigationId: created.id as string } })).toBe(2);
    const revision = await prisma.approvalDecision.findFirstOrThrow({
      where: { proposal: { investigationId: created.id as string }, action: "REVISE" },
    });
    expect(revision).toMatchObject({ action: "REVISE", comment: "Add a rollback step" });
  }, 60_000);

  it("rejects without creating a task", async () => {
    const created = await createInvestigation();
    const rejected = await decide(created.id as string, reviewerToken, "REJECT", 1, "No exposure accepted").expect(201);
    expect(rejected.body.status).toBe("REJECTED");
    expect(await prisma.remediationTask.count({ where: { investigationId: created.id as string } })).toBe(0);
  }, 60_000);

  it("resumes the same checkpoint after backend restart", async () => {
    const created = await createInvestigation();
    await app.close();
    app = await startApp();
    const approved = await decide(created.id as string, reviewerToken, "APPROVE", 1).expect(201);
    expect(approved.body.status).toBe("APPROVED");
    expect(await prisma.remediationTask.count({ where: { investigationId: created.id as string } })).toBe(1);
  }, 60_000);

  it("accepts only one concurrent decision", async () => {
    const created = await createInvestigation();
    const responses = await Promise.all([
      decide(created.id as string, reviewerToken, "APPROVE", 1),
      decide(created.id as string, reviewerToken, "APPROVE", 1),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await prisma.remediationTask.count({ where: { investigationId: created.id as string } })).toBe(1);
  }, 60_000);
});
