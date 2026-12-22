export const INGESTION_QUEUE_NAME = "document-ingestion";
export const FOUNDATION_CHECK_JOB_NAME = "foundation-check";
export { EMBEDDING_DIMENSIONS } from "./constants";
export { SafeTelemetry, safeTraceMetadata, type SafeTraceMetadata, type SafeTelemetryOptions } from "./safe-telemetry";

export { createPrismaClient } from "./database";
export {
  searchVectorCandidates,
  searchKeywordCandidates,
  type KnowledgeCandidate,
  type KnowledgeFilters,
  type DocumentKind,
} from "./knowledge-search";
export { enqueueIngestion, type IngestionQueue } from "./enqueue-ingestion";
export { reserveLiveDeepSeekRequest } from "./live-model-budget";
export { QwenEmbeddings, type EmbeddingClient, type QwenEmbeddingOptions } from "./qwen-embeddings";
export {
  ingestionJobSchema,
  INGESTION_JOB_NAME,
  SCHEDULED_INGESTION_JOB_NAME,
  type IngestionJobPayload,
  type IngestionJobRequest,
} from "./ingestion-job";
export {
  checkInfrastructure,
  validateInfrastructureEnvironment,
  validateRedisEnvironment,
  redisConnectionOptions,
} from "./infrastructure";
