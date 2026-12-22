import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SafeTelemetry, safeTraceMetadata, type SafeTraceMetadata } from "@copilot/shared";

@Injectable()
export class BackendTelemetryService {
  private readonly telemetry: SafeTelemetry;

  constructor(config: ConfigService) {
    const project = config.get<string>("LANGSMITH_PROJECT") ?? "vulnerability-copilot";
    this.telemetry = new SafeTelemetry({
      enabled: config.get<string>("LANGSMITH_TRACING") === "true",
      apiKey: config.get<string>("LANGSMITH_API_KEY"),
      project: `${project}-api`,
    });
  }

  run<T>(name: string, metadata: SafeTraceMetadata, operation: () => Promise<T>): Promise<T> {
    return this.telemetry.run(name, { application: "backend", ...metadata }, operation);
  }

  graphConfig(threadId: string, investigationId: string) {
    return {
      configurable: { thread_id: threadId },
      metadata: safeTraceMetadata({ threadId, investigationId, application: "backend" }),
      tags: ["investigation"],
    };
  }
}
