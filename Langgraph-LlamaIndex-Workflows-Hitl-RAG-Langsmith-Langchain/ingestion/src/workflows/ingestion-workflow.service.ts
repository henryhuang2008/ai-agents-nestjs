import { createHash, randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { createWorkflow, workflowEvent } from "@llamaindex/workflow";
import { type IngestionJobPayload } from "@copilot/shared";
import { chunkDocument, type TextChunk } from "../chunking/chunk-document";
import { IngestionDatabaseService } from "../database/ingestion-database.service";
import { EmbeddingProviderService } from "../embeddings/embedding-provider.service";
import { SourceLoaderService } from "../loaders/source-loader.service";
import { SourceBatch, SourceDocument } from "../loaders/source-loader";
import { IngestionTelemetryService } from "../observability/ingestion-telemetry.service";

interface DocumentWork {
  document: SourceDocument;
  contentHash: string;
  chunks: TextChunk[];
  vectors?: number[][];
  skipped?: boolean;
  error?: string;
}

export interface IngestionSummary {
  fetched: number;
  inserted: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: string[];
}

interface WorkflowInput {
  payload: IngestionJobPayload;
  sourceId: string;
  cursor: string | null;
}

interface WorkflowBatch {
  sourceId: string;
  batch: SourceBatch;
}

interface WorkflowDocuments extends WorkflowBatch {
  documents: SourceDocument[];
}

interface WorkflowWork extends WorkflowBatch {
  work: DocumentWork[];
}

const startEvent = workflowEvent<WorkflowInput>();
const loadedEvent = workflowEvent<WorkflowBatch>();
const parsedEvent = workflowEvent<WorkflowDocuments>();
const metadataEvent = workflowEvent<WorkflowWork>();
const chunkedEvent = workflowEvent<WorkflowWork>();
const embeddedEvent = workflowEvent<WorkflowWork>();
const persistedEvent = workflowEvent<IngestionSummary>();
const completedEvent = workflowEvent<IngestionSummary>();

@Injectable()
export class IngestionWorkflowService {
  constructor(
    private readonly database: IngestionDatabaseService,
    private readonly loaders: SourceLoaderService,
    private readonly embeddings: EmbeddingProviderService,
    private readonly telemetry: IngestionTelemetryService,
  ) {}

  async run(
    input: WorkflowInput,
    onProgress?: (percent: number) => Promise<void>,
  ): Promise<IngestionSummary> {
    return this.telemetry.run("ingestion.workflow", {
      jobId: input.payload.jobId, source: input.payload.source,
    }, async () => {
    const workflow = createWorkflow();

    workflow.handle([startEvent], async (_context, event) => {
      try {
        const batch = await this.telemetry.run("ingestion.load", {
          jobId: input.payload.jobId, source: input.payload.source, stage: "load",
        }, () => this.loaders.load(event.data.payload, event.data.cursor));
        return loadedEvent.with({ sourceId: event.data.sourceId, batch });
      } catch (error) {
        return completedEvent.with({
          fetched: 0, inserted: 0, updated: 0, skipped: 0, failed: 1,
          errors: [this.errorMessage(error)],
        });
      }
    });

    workflow.handle([loadedEvent], async (_context, event) => this.telemetry.run("ingestion.parse", {
      jobId: input.payload.jobId, source: input.payload.source, stage: "parse",
      documentCount: event.data.batch.documents.length,
    }, async () => {
      const documents = event.data.batch.documents.map((document) => ({
        ...document,
        pages: document.pages.map((page) => ({
          ...page,
          text: page.text.replace(/\r\n/g, "\n").trim(),
        })),
      }));
      return parsedEvent.with({ ...event.data, documents });
    }));

    workflow.handle([parsedEvent], async (_context, event) => this.telemetry.run("ingestion.metadata", {
      jobId: input.payload.jobId, source: input.payload.source, stage: "metadata",
      documentCount: event.data.documents.length,
    }, async () => {
      const work = event.data.documents.map((document) => ({
        document,
        contentHash: createHash("sha256")
          .update(JSON.stringify({
            title: document.title,
            sourceUrl: document.sourceUrl,
            pages: document.pages,
          }))
          .digest("hex"),
        chunks: [] as TextChunk[],
      }));
      return metadataEvent.with({
        sourceId: event.data.sourceId,
        batch: event.data.batch,
        work,
      });
    }));

    workflow.handle([metadataEvent], async (_context, event) => this.telemetry.run("ingestion.chunk", {
      jobId: input.payload.jobId, source: input.payload.source, stage: "chunk",
      documentCount: event.data.work.length,
    }, async () => {
      const work: DocumentWork[] = [];
      for (const item of event.data.work) {
        const existing = await this.database.client.document.findUnique({
          where: {
            sourceId_externalId: {
              sourceId: event.data.sourceId,
              externalId: item.document.externalId,
            },
          },
          select: {
            versions: {
              where: { status: "ACTIVE" },
              select: { contentHash: true },
              take: 1,
            },
          },
        });
        work.push({
          ...item,
          skipped: existing?.versions[0]?.contentHash === item.contentHash,
          chunks: chunkDocument(item.document),
        });
      }
      return chunkedEvent.with({ ...event.data, work });
    }));

    workflow.handle([chunkedEvent], async (_context, event) => this.telemetry.run("ingestion.embed", {
      jobId: input.payload.jobId, source: input.payload.source, stage: "embed",
      chunkCount: event.data.work.reduce((total, item) => total + item.chunks.length, 0),
      provider: "bailian",
    }, async () => {
      const work = [...event.data.work];
      const pending = work.flatMap((item, documentIndex) => {
        if (item.skipped) {
          return [];
        }
        if (item.chunks.length === 0) {
          item.error = "Document contains no searchable text";
          return [];
        }
        item.vectors = new Array<number[]>(item.chunks.length);
        return item.chunks.map((chunk, chunkIndex) => ({
          documentIndex,
          chunkIndex,
          text: chunk.text,
        }));
      });
      if (pending.length) {
        let embeddings: ReturnType<EmbeddingProviderService["create"]>;
        try {
          embeddings = this.embeddings.create();
        } catch (error) {
          for (const item of work) {
            if (!item.skipped && !item.error) {
              item.error = this.errorMessage(error);
            }
          }
          return embeddedEvent.with({ ...event.data, work });
        }
        const batches = Array.from(
          { length: Math.ceil(pending.length / 10) },
          (_item, index) => pending.slice(index * 10, (index + 1) * 10),
        );
        await this.telemetry.run("ingestion.embedding_batches", {
          jobId: input.payload.jobId, provider: "bailian", requestCount: batches.length,
        }, async () => undefined);
        for (let start = 0; start < batches.length; start += 2) {
          await Promise.all(batches.slice(start, start + 2).map(async (batch) => {
            try {
              const vectors = await embeddings.embedDocuments(batch.map((item) => item.text));
              batch.forEach((item, index) => {
                work[item.documentIndex].vectors![item.chunkIndex] = vectors[index];
              });
            } catch (error) {
              batch.forEach((item) => {
                work[item.documentIndex].error = this.errorMessage(error);
              });
            }
          }));
        }
      }
      return embeddedEvent.with({ ...event.data, work });
    }));

    workflow.handle([embeddedEvent], async (_context, event) => this.telemetry.run("ingestion.persist", {
      jobId: input.payload.jobId, source: input.payload.source, stage: "persist",
      documentCount: event.data.work.length,
    }, async () => {
      const summary: IngestionSummary = {
        fetched: event.data.work.length,
        inserted: 0,
        updated: 0,
        skipped: 0,
        failed: 0,
        errors: [],
      };
      for (const [index, item] of event.data.work.entries()) {
        if (item.skipped) {
          summary.skipped += 1;
        } else if (item.error) {
          summary.failed += 1;
          summary.errors.push(`${item.document.externalId}: ${item.error}`);
        } else {
          try {
            const result = await this.persistDocument(event.data.sourceId, item);
            summary[result] += 1;
          } catch (error) {
            summary.failed += 1;
            summary.errors.push(`${item.document.externalId}: ${this.errorMessage(error)}`);
          }
        }
        await onProgress?.(Math.round(((index + 1) / event.data.work.length) * 100));
      }
      if (summary.failed === 0) {
        await this.database.client.source.update({
          where: { id: event.data.sourceId },
          data: {
            cursor: event.data.batch.cursor,
            lastSyncedAt: event.data.batch.complete ? new Date() : undefined,
          },
        });
      }
      return persistedEvent.with(summary);
    }));

    workflow.handle([persistedEvent], (_context, event) => completedEvent.with(event.data));
    const context = workflow.createContext();
    const completion = context.stream.filter(completedEvent).take(1).toArray();
    context.sendEvent(startEvent.with(input));
    const [result] = await completion;
    return result.data;
    });
  }

  private async persistDocument(
    sourceId: string,
    item: DocumentWork,
  ): Promise<"inserted" | "updated" | "skipped"> {
    return this.database.client.$transaction(async (transaction) => {
      const key = `${sourceId}:${item.document.externalId}`;
      await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text AS locked`;
      const document = await transaction.document.upsert({
        where: { sourceId_externalId: { sourceId, externalId: item.document.externalId } },
        create: {
          sourceId,
          externalId: item.document.externalId,
          title: item.document.title,
          sourceUrl: item.document.sourceUrl,
        },
        update: {
          title: item.document.title,
          sourceUrl: item.document.sourceUrl,
        },
      });
      const active = await transaction.documentVersion.findFirst({
        where: { documentId: document.id, status: "ACTIVE" },
      });
      if (active?.contentHash === item.contentHash) {
        return "skipped";
      }
      const latest = await transaction.documentVersion.findFirst({
        where: { documentId: document.id },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      const version = await transaction.documentVersion.create({
        data: {
          documentId: document.id,
          version: (latest?.version ?? 0) + 1,
          contentHash: item.contentHash,
          status: "PROCESSING",
        },
      });
      for (const [index, chunk] of item.chunks.entries()) {
        const vector = JSON.stringify(item.vectors?.[index]);
        if (!item.vectors?.[index]) {
          throw new Error("Missing chunk embedding");
        }
        await transaction.$executeRaw`
          INSERT INTO "DocumentChunk" ("id", "versionId", "ordinal", "text", "page", "embedding")
          VALUES (${randomUUID()}, ${version.id}, ${chunk.ordinal}, ${chunk.text},
                  ${chunk.page ?? null}, ${vector}::vector)
        `;
      }
      await transaction.documentVersion.updateMany({
        where: { documentId: document.id, status: "ACTIVE" },
        data: { status: "SUPERSEDED" },
      });
      await transaction.documentVersion.update({
        where: { id: version.id },
        data: { status: "ACTIVE", publishedAt: new Date() },
      });
      return active ? "updated" : "inserted";
    });
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "Unknown ingestion error";
  }
}
