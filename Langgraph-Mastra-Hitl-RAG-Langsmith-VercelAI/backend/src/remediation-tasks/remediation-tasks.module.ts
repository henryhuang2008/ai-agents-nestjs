import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { RemediationTasksController } from "./remediation-tasks.controller";
import { RemediationTasksService } from "./remediation-tasks.service";

@Module({
  imports: [AuthModule],
  controllers: [RemediationTasksController],
  providers: [RemediationTasksService],
})
export class RemediationTasksModule {}
