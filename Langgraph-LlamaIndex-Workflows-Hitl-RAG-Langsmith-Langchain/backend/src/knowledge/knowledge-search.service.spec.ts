import { randomUUID } from "node:crypto";
import { jest } from "@jest/globals";
import { createPrismaClient, EMBEDDING_DIMENSIONS } from "@copilot/shared";
import { PrismaService } from "../database/prisma.service";
import { QwenEmbeddingService } from "../retrieval/qwen-embedding.service";
import { BackendTelemetryService } from "../observability/backend-telemetry.service";
import { KnowledgeSearchService } from "./knowledge-search.service";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const databaseSuite = testDatabaseUrl ? describe : describe.skip;

databaseSuite("hybrid knowledge search", () => {
  const prisma = createPrismaClient(testDatabaseUrl!);
  const marker = randomUUID();
  const queryVector = [1, ...Array(EMBEDDING_DIMENSIONS - 1).fill(0)] as number[];
  const otherVector = [0, 1, ...Array(EMBEDDING_DIMENSIONS - 2).fill(0)] as number[];
  const embedQuery = jest.fn(async () => queryVector);
  const service = new KnowledgeSearchService(
    prisma as PrismaService,
    { embedQuery } as unknown as QwenEmbeddingService,
    {
      run: async (_name: string, _metadata: unknown, operation: () => Promise<unknown>) => operation(),
      callbacks: () => [],
    } as unknown as BackendTelemetryService,
  );
  const sourceIds: string[] = [];
  const documentIds: string[] = [];
  let activeVersionId: string;
  let supersededVersionId: string;
  let nvdVersionId: string;

  async function addChunk(versionId: string, text: string, vector: number[], page: number | null = null) {
    const id = randomUUID();
    await prisma.$executeRaw`
      INSERT INTO "DocumentChunk" ("id", "versionId", "ordinal", "text", "page", "embedding")
      VALUES (${id}, ${versionId}, 0, ${text}, ${page}, ${JSON.stringify(vector)}::vector)
    `;
    return id;
  }

  beforeAll(async () => {
    const existingFile = await prisma.source.findUnique({ where: { name: "file" } });
    const fileSource = existingFile ?? await prisma.source.create({ data: { name: "file" } });
    const existingNvd = await prisma.source.findUnique({ where: { name: "nvd" } });
    const nvdSource = existingNvd ?? await prisma.source.create({ data: { name: "nvd" } });
    if (!existingFile) sourceIds.push(fileSource.id);
    if (!existingNvd) sourceIds.push(nvdSource.id);
    const runbook = await prisma.document.create({
      data: {
        sourceId: fileSource.id,
        externalId: `log4j-${marker}.md`,
        title: "Log4j remediation runbook",
      },
    });
    documentIds.push(runbook.id);
    const old = await prisma.documentVersion.create({
      data: { documentId: runbook.id, version: 1, contentHash: "old", status: "SUPERSEDED" },
    });
    supersededVersionId = old.id;
    await addChunk(old.id, "Outdated CVE-2021-44228 procedure", queryVector);
    const active = await prisma.documentVersion.create({
      data: { documentId: runbook.id, version: 2, contentHash: "new", status: "ACTIVE", publishedAt: new Date() },
    });
    activeVersionId = active.id;
    await addChunk(active.id, "Patch log4j-core and restart affected systems for CVE-2021-44228", queryVector, 2);
    const nvd = await prisma.document.create({
      data: {
        sourceId: nvdSource.id,
        externalId: `CVE-2021-${marker.slice(0, 8)}`,
        title: "CVE-2021-44228 Log4j",
        sourceUrl: "https://nvd.nist.gov/vuln/detail/CVE-2021-44228",
      },
    });
    documentIds.push(nvd.id);
    const nvdVersion = await prisma.documentVersion.create({
      data: { documentId: nvd.id, version: 1, contentHash: "nvd", status: "ACTIVE", publishedAt: new Date() },
    });
    nvdVersionId = nvdVersion.id;
    await addChunk(nvdVersion.id, "CVE-2021-44228 remote code execution in log4j", otherVector);
  });

  afterAll(async () => {
    await prisma.document.deleteMany({ where: { id: { in: documentIds } } });
    for (const sourceId of sourceIds) {
      await prisma.source.delete({ where: { id: sourceId } });
    }
    await prisma.$disconnect();
  });

  it("returns published, cited chunks with hybrid ranks and excludes superseded text", async () => {
    const results = await service.search({ query: "CVE-2021-44228 log4j", limit: 5 });
    expect(results.length).toBeGreaterThanOrEqual(2);
    expect(results.some((item) => item.versionId === supersededVersionId)).toBe(false);
    expect(results).toEqual(expect.arrayContaining([
      expect.objectContaining({
        versionId: activeVersionId,
        sourceUrl: null,
        page: 2,
        version: 2,
        vectorRank: expect.any(Number),
        keywordRank: expect.any(Number),
      }),
    ]));
    expect(embedQuery).toHaveBeenCalledWith("CVE-2021-44228 log4j");
  });

  it("filters source, type and CVE while preserving LangChain metadata", async () => {
    const fileResults = await service.search({
      query: "log4j remediation",
      limit: 5,
      source: "file",
      type: "markdown",
    });
    expect(fileResults.some((item) => item.versionId === activeVersionId)).toBe(true);
    expect(fileResults.every((item) => item.source === "file" && item.type === "markdown")).toBe(true);
    const filtered = await service.search({
      query: "CVE-2021-44228",
      limit: 5,
      source: "nvd",
      type: "nvd",
      cveId: "CVE-2021-44228",
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].source).toBe("nvd");
    expect(await service.search({ query: "log4j", limit: 5, cveId: "CVE-2099-9999" })).toEqual([]);
    const documents = await service.asRetriever({ cveId: "CVE-2021-44228" }, 2).invoke("log4j");
    expect(documents[0].metadata).toMatchObject({ evidenceId: expect.any(String), versionId: expect.any(String) });
    expect(documents[0].pageContent).toContain("log4j");
  });

  it("retrieves the expected evidence first for exact and semantic fixture queries", async () => {
    const fixtures = [
      { query: "log4j-core patch", source: "file" as const, expected: activeVersionId },
      { query: "software exposure fix", source: "file" as const, expected: activeVersionId },
      { query: "CVE-2021-44228", source: "nvd" as const, expected: nvdVersionId },
    ];
    const topOneHits = await Promise.all(fixtures.map(async (fixture) => {
      const results = await service.search({ query: fixture.query, source: fixture.source, limit: 1 });
      return results[0]?.versionId === fixture.expected;
    }));
    expect(topOneHits).toEqual([true, true, true]);
  });
});
