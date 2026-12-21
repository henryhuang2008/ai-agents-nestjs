import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { KnowledgeModule } from "../knowledge/knowledge.module";
import { LlmModule } from "../llm/llm.module";
import { InvestigationGraphService } from "./investigation-graph.service";
import { GraphCheckpointService } from "./graph-checkpoint.service";
import { InventoryToolService, KnowledgeToolService } from "./investigation-tools.service";
import { InvestigationsController } from "./investigations.controller";
import { InvestigationsService } from "./investigations.service";
import { PublicIntelService } from "./public-intel";

@Module({
  imports: [AuthModule, KnowledgeModule, LlmModule],
  controllers: [InvestigationsController],
  providers: [
    PublicIntelService,
    GraphCheckpointService,
    InventoryToolService,
    KnowledgeToolService,
    InvestigationGraphService,
    InvestigationsService,
  ],
  exports: [InvestigationGraphService, InvestigationsService],
})
export class InvestigationsModule {}
