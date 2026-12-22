import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { IngestionJobsController } from "./ingestion-jobs.controller";
import { IngestionJobsService } from "./ingestion-jobs.service";

@Module({
  imports: [AuthModule],
  controllers: [IngestionJobsController],
  providers: [IngestionJobsService],
  exports: [IngestionJobsService],
})
export class IngestionJobsModule {}
