import { Controller, Get, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { RemediationTaskDto } from "./dto/remediation-task.dto";
import { RemediationTasksService } from "./remediation-tasks.service";

@ApiTags("remediation-tasks")
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: "Authentication required" })
@Controller("remediation-tasks")
@UseGuards(JwtAuthGuard, RolesGuard)
export class RemediationTasksController {
  constructor(private readonly tasks: RemediationTasksService) {}

  @Get()
  @ApiOperation({ summary: "List approved remediation tasks" })
  @ApiOkResponse({ type: [RemediationTaskDto] })
  list(): Promise<RemediationTaskDto[]> {
    return this.tasks.list();
  }
}
