import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { EMBEDDING_DIMENSIONS, QwenEmbeddings } from "@copilot/shared";

@Injectable()
export class EmbeddingProviderService {
  constructor(private readonly config: ConfigService) {}

  create(): QwenEmbeddings {
    const apiKey = this.config.get<string>("BAILIAN_API_KEY");
    const baseUrl = this.config.get<string>("BAILIAN_BASE_URL");
    if (!apiKey || !baseUrl) {
      throw new Error("BAILIAN_API_KEY and BAILIAN_BASE_URL are required for ingestion");
    }
    const dimensions = Number(
      this.config.get<string>("BAILIAN_EMBEDDING_DIMENSIONS") ?? EMBEDDING_DIMENSIONS,
    );
    if (dimensions !== EMBEDDING_DIMENSIONS) {
      throw new Error("Bailian embedding dimensions must match pgvector");
    }
    return new QwenEmbeddings({
      apiKey,
      baseUrl,
      model: this.config.get<string>("BAILIAN_EMBEDDING_MODEL") ?? "text-embedding-v4",
      dimensions,
    });
  }
}
