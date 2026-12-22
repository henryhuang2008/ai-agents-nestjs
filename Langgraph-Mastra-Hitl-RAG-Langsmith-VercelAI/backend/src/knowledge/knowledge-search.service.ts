import { Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import {
  type KnowledgeFilters,
  searchKeywordCandidates,
  searchVectorCandidates,
} from "@copilot/shared";
import { PrismaService } from "../database/prisma.service";
import { QwenEmbeddingService } from "../retrieval/qwen-embedding.service";
import { fuseCandidates, type KnowledgeEvidence } from "./rrf";
import { BackendTelemetryService } from "../observability/backend-telemetry.service";

export interface KnowledgeSearchRequest extends KnowledgeFilters {
  query: string;
  limit: number;
}

@Injectable()
export class KnowledgeSearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: QwenEmbeddingService,
    private readonly telemetry: BackendTelemetryService,
  ) {}

  async search(request: KnowledgeSearchRequest): Promise<KnowledgeEvidence[]> {
    return this.telemetry.run("knowledge.search", { source: request.source ?? null }, async () => {
      const candidateLimit = Math.min(80, Math.max(20, request.limit * 4));
      const filters: KnowledgeFilters = {
        source: request.source,
        type: request.type,
        cveId: request.cveId,
      };
      const [embedding, keyword] = await Promise.all([
        this.embeddings.embedQuery(request.query),
        searchKeywordCandidates(this.prisma, request.query, filters, candidateLimit),
      ]);
      const vector = await searchVectorCandidates(this.prisma, embedding, filters, candidateLimit);
      const results = fuseCandidates(vector, keyword, request.limit);
      await this.telemetry.run("knowledge.results", {
        resultCount: results.length,
        resultFingerprints: results.map((item) => createHash("sha256").update(item.id).digest("hex").slice(0, 12)).join(","),
      }, async () => undefined);
      return results;
    });
  }

}
