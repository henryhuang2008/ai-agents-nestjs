import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { embed, embedMany } from "ai";

export interface EmbeddingClient {
  embedDocuments(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

export interface QwenEmbeddingOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  dimensions: number;
  timeoutMs?: number;
}

export class QwenEmbeddings {
  private readonly client: EmbeddingClient;

  constructor(
    private readonly options: QwenEmbeddingOptions,
    client?: EmbeddingClient,
  ) {
    if (!Number.isInteger(options.dimensions) || options.dimensions <= 0) {
      throw new Error("Embedding dimensions must be a positive integer");
    }
    if (client) {
      this.client = client;
    } else {
      const provider = createOpenAICompatible({
        name: "bailian",
        apiKey: options.apiKey,
        baseURL: options.baseUrl,
      });
      const model = provider.embeddingModel(options.model);
      this.client = {
        embedDocuments: async (texts) => (await embedMany({
          model, values: texts, maxRetries: 0,
          abortSignal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
          providerOptions: { bailian: { dimensions: options.dimensions } },
        })).embeddings,
        embedQuery: async (text) => (await embed({
          model, value: text, maxRetries: 0,
          abortSignal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
          providerOptions: { bailian: { dimensions: options.dimensions } },
        })).embedding,
      };
    }
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    if (texts.some((text) => !text.trim())) {
      throw new Error("Embedding input must contain nonempty text");
    }
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += 10) {
      const batch = texts.slice(start, start + 10);
      let result: number[][];
      try {
        result = await this.client.embedDocuments(batch);
      } catch {
        throw new Error("Bailian embedding request failed");
      }
      if (result.length !== batch.length) {
        throw new Error("Bailian returned an unexpected number of embeddings");
      }
      result.forEach((vector) => this.validateVector(vector));
      vectors.push(...result);
    }
    return vectors;
  }

  async embedQuery(text: string): Promise<number[]> {
    if (!text.trim()) {
      throw new Error("Embedding query must contain nonempty text");
    }
    let vector: number[];
    try {
      vector = await this.client.embedQuery(text);
    } catch {
      throw new Error("Bailian embedding request failed");
    }
    this.validateVector(vector);
    return vector;
  }

  private validateVector(vector: number[]): void {
    if (vector.length !== this.options.dimensions || vector.some((value) => !Number.isFinite(value))) {
      throw new Error("Bailian returned an invalid embedding vector");
    }
  }
}
