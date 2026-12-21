import { Module } from "@nestjs/common";
import { QwenEmbeddingService } from "./qwen-embedding.service";

@Module({
  providers: [QwenEmbeddingService],
  exports: [QwenEmbeddingService],
})
export class EmbeddingsModule {}
