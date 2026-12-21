import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { EmbeddingsModule } from "../retrieval/embeddings.module";
import { KnowledgeController } from "./knowledge.controller";
import { KnowledgeSearchService } from "./knowledge-search.service";

@Module({
  imports: [AuthModule, EmbeddingsModule],
  controllers: [KnowledgeController],
  providers: [KnowledgeSearchService],
  exports: [KnowledgeSearchService],
})
export class KnowledgeModule {}
