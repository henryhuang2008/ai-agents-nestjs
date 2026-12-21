import { Client } from "langsmith/client";
import { getCurrentRunTree, traceable } from "langsmith/traceable";

export type SafeTraceMetadata = Record<string, string | number | boolean | null | undefined>;

const visibleKeys = new Set([
  "application", "stage", "source", "status", "jobId", "investigationId", "threadId",
  "proposalVersion", "model", "provider", "documentCount", "chunkCount", "resultCount",
  "tool", "errorCode", "attempt", "runId", "datasetVersion",
  "resultFingerprints",
  "requestCount",
  "ls_model_name", "ls_provider", "ls_model_type", "ls_temperature", "ls_max_tokens",
]);

export function safeTraceMetadata(values: Record<string, unknown>): Record<string, string | number | boolean | null> {
  return Object.fromEntries(Object.entries(values)
    .filter(([key, value]) => visibleKeys.has(key)
      && (value === null || ["string", "number", "boolean"].includes(typeof value)))) as Record<string, string | number | boolean | null>;
}

export interface SafeTelemetryOptions {
  enabled: boolean;
  apiKey?: string;
  project: string;
}

export class SafeTelemetry {
  readonly client: Client | null;

  constructor(readonly options: SafeTelemetryOptions) {
    if (options.enabled && !options.apiKey) {
      throw new Error("LANGSMITH_API_KEY is required when LangSmith tracing is enabled");
    }
    this.client = options.enabled ? new Client({
      apiKey: options.apiKey,
      hideInputs: true,
      hideOutputs: true,
      hideMetadata: safeTraceMetadata,
      anonymizer: (values) => "error" in values ? { error: "redacted" } : values,
      omitTracedRuntimeInfo: true,
    }) : null;
  }

  async run<T>(name: string, metadata: SafeTraceMetadata, operation: () => Promise<T>): Promise<T> {
    if (!this.client) return operation();
    const traced = traceable(async () => {
      try {
        const value = await operation();
        const run = getCurrentRunTree();
        if (run) run.metadata = { ...run.metadata, status: metadata.status ?? "completed" };
        return { ok: true as const, value };
      } catch (error) {
        const run = getCurrentRunTree();
        if (run) run.metadata = { ...run.metadata, status: "failed" };
        return { ok: false as const, error };
      }
    }, {
      name,
      run_type: "chain",
      project_name: this.options.project,
      client: this.client,
      tracingEnabled: true,
      metadata: safeTraceMetadata(metadata),
      processInputs: () => ({}),
      processOutputs: () => ({}),
    });
    const result = await traced();
    if (!result.ok) throw result.error;
    return result.value;
  }
}
