import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { IngestionJobsModule } from "../ingestion-jobs/ingestion-jobs.module";
import { DocumentsController } from "./documents.controller";
import { DocumentsService } from "./documents.service";

@Module({
  imports: [AuthModule, IngestionJobsModule],
  controllers: [DocumentsController],
  providers: [DocumentsService],
})
export class DocumentsModule {}
