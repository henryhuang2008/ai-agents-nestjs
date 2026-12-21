import { z } from "zod";

export const INGESTION_JOB_NAME = "ingest-document-source";
export const SCHEDULED_INGESTION_JOB_NAME = "scheduled-document-source";

export const ingestionJobSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("nvd"),
    limit: z.number().int().min(1).max(100).default(20),
    jobId: z.uuid().optional(),
  }),
  z.object({
    source: z.literal("cisa-kev"),
    limit: z.number().int().min(1).max(100).default(20),
    jobId: z.uuid().optional(),
  }),
  z.object({
    source: z.literal("file"),
    filePath: z.string().min(1),
    externalId: z.string().min(1).optional(),
    limit: z.number().int().min(1).max(100).default(20),
    jobId: z.uuid().optional(),
  }),
]);

export type IngestionJobPayload = z.infer<typeof ingestionJobSchema>;
export type IngestionJobRequest = IngestionJobPayload extends infer Variant
  ? Variant extends unknown
    ? Omit<Variant, "jobId">
    : never
  : never;
