import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { EMBEDDING_DIMENSIONS, QwenEmbeddings } from "@copilot/shared";
import { BackendTelemetryService } from "../observability/backend-telemetry.service";

@Injectable()
export class QwenEmbeddingService {
  constructor(
    private readonly config: ConfigService,
    private readonly telemetry: BackendTelemetryService,
  ) {}

  embedDocuments(texts: string[]): Promise<number[][]> {
    return this.telemetry.run("provider.qwen.embed_documents", {
      provider: "bailian", model: this.config.get<string>("BAILIAN_EMBEDDING_MODEL") ?? "text-embedding-v4",
      documentCount: texts.length,
      requestCount: Math.ceil(texts.length / 10),
    }, () => this.createAdapter().embedDocuments(texts));
  }

  embedQuery(text: string): Promise<number[]> {
    return this.telemetry.run("provider.qwen.embed_query", {
      provider: "bailian", model: this.config.get<string>("BAILIAN_EMBEDDING_MODEL") ?? "text-embedding-v4",
      requestCount: 1,
    }, () => this.createAdapter().embedQuery(text));
  }

  private createAdapter(): QwenEmbeddings {
    const apiKey = this.config.get<string>("BAILIAN_API_KEY");
    const baseUrl = this.config.get<string>("BAILIAN_BASE_URL");
    if (!apiKey || !baseUrl) {
      throw new Error("BAILIAN_API_KEY and BAILIAN_BASE_URL are required for embeddings");
    }
    const dimensions = Number(
      this.config.get<string>("BAILIAN_EMBEDDING_DIMENSIONS") ?? EMBEDDING_DIMENSIONS,
    );
    if (dimensions !== EMBEDDING_DIMENSIONS) {
      throw new Error("Embedding dimensions must match the pgvector schema");
    }
    return new QwenEmbeddings({
      apiKey,
      baseUrl,
      model: this.config.get<string>("BAILIAN_EMBEDDING_MODEL") ?? "text-embedding-v4",
      dimensions,
    });
  }
}
