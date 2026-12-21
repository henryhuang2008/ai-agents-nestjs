import { randomUUID } from "node:crypto";
import { createPrismaClient, QwenEmbeddings } from "@copilot/shared";
import { IngestionDatabaseService } from "../database/ingestion-database.service";
import { EmbeddingProviderService } from "../embeddings/embedding-provider.service";
import { SourceLoaderService } from "../loaders/source-loader.service";
import { IngestionWorkflowService } from "./ingestion-workflow.service";
import { IngestionTelemetryService } from "../observability/ingestion-telemetry.service";

const databaseUrl = process.env.TEST_DATABASE_URL;
const databaseSuite = databaseUrl ? describe : describe.skip;

databaseSuite("LlamaIndex ingestion workflow", () => {
  const prisma = createPrismaClient(databaseUrl!);
  const sourceName = `workflow-test-${randomUUID()}`;
  let sourceId: string;
  let text = "Initial security policy text";
  let failEmbedding = false;
  let embeddingCalls = 0;
  let extraDocuments = 0;
  const batchSizes: number[] = [];
  const loader = {
    async load() {
      return {
        documents: [{
          externalId: "fixture.md",
          title: "Fixture policy",
          pages: [{ text }],
        }, ...Array.from({ length: extraDocuments }, (_item, index) => ({
          externalId: `extra-${index}.md`,
          title: `Extra policy ${index}`,
          pages: [{ text: `Extra security policy ${index}` }],
        }))],
        cursor: "test-cursor",
        complete: true,
      };
    },
  } as unknown as SourceLoaderService;
  const embeddingProvider = {
    create() {
      return new QwenEmbeddings({
        apiKey: "unused",
        baseUrl: "https://example.com",
        model: "text-embedding-v4",
        dimensions: 1024,
      }, {
        async embedDocuments(chunks) {
          embeddingCalls += 1;
          batchSizes.push(chunks.length);
          if (failEmbedding) {
            throw new Error("fixture embedding failure");
          }
          return chunks.map(() => Array(1024).fill(0.01) as number[]);
        },
        async embedQuery() {
          return Array(1024).fill(0.01) as number[];
        },
      });
    },
  } as EmbeddingProviderService;
  const workflow = new IngestionWorkflowService(
    { client: prisma } as IngestionDatabaseService,
    loader,
    embeddingProvider,
    { run: async (_name: string, _metadata: unknown, operation: () => Promise<unknown>) => operation() } as IngestionTelemetryService,
  );

  beforeAll(async () => {
    const source = await prisma.source.create({ data: { name: sourceName } });
    sourceId = source.id;
  });

  afterAll(async () => {
    await prisma.documentChunk.deleteMany({
      where: { version: { document: { sourceId } } },
    });
    await prisma.documentVersion.deleteMany({ where: { document: { sourceId } } });
    await prisma.document.deleteMany({ where: { sourceId } });
    await prisma.source.delete({ where: { id: sourceId } });
    await prisma.$disconnect();
  });

  it("indexes, skips unchanged content, publishes updates and preserves the active version on failure", async () => {
    const input = {
      sourceId,
      cursor: null,
      payload: { source: "file" as const, filePath: "unused", limit: 20 },
    };
    const first = await workflow.run(input);
    expect(first).toMatchObject({ inserted: 1 });
    expect((await workflow.run(input)).skipped).toBe(1);
    expect(embeddingCalls).toBe(1);
    text = "Updated security policy text";
    expect((await workflow.run(input)).updated).toBe(1);

    const document = await prisma.document.findUniqueOrThrow({
      where: { sourceId_externalId: { sourceId, externalId: "fixture.md" } },
      include: { versions: true },
    });
    expect(document.versions.map((version) => version.status).sort())
      .toEqual(["ACTIVE", "SUPERSEDED"]);

    text = "A third version that fails embedding";
    failEmbedding = true;
    const failed = await workflow.run(input);
    expect(failed.failed).toBe(1);
    expect(await prisma.documentVersion.count({
      where: { documentId: document.id, status: "ACTIVE" },
    })).toBe(1);
    expect(await prisma.documentVersion.count({ where: { documentId: document.id } })).toBe(2);
  }, 30_000);

  it("batches chunks across multiple documents", async () => {
    text = "Updated security policy text";
    failEmbedding = false;
    extraDocuments = 11;
    const result = await workflow.run({
      sourceId,
      cursor: "test-cursor",
      payload: { source: "file", filePath: "unused", limit: 20 },
    });
    expect(result.inserted).toBe(11);
    expect(result.skipped).toBe(1);
    expect(batchSizes.slice(-2)).toEqual([10, 1]);
  }, 30_000);
});
