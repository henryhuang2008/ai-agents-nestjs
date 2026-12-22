import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { CreateIngestionJobDto, IngestionJobResponseDto } from "./dto/create-ingestion-job.dto";
import { IngestionJobsService } from "./ingestion-jobs.service";

@ApiTags("ingestion-jobs")
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: "Authentication required" })
@Controller("ingestion/jobs")
@UseGuards(JwtAuthGuard, RolesGuard)
export class IngestionJobsController {
  constructor(private readonly jobs: IngestionJobsService) {}

  @Post()
  @HttpCode(202)
  @ApiOperation({ summary: "Queue an NVD or CISA synchronization" })
  @ApiAcceptedResponse({ type: IngestionJobResponseDto })
  @ApiBadRequestResponse({ description: "Invalid source or limit" })
  enqueue(@Body() dto: CreateIngestionJobDto) {
    return this.jobs.enqueue({ source: dto.source, limit: dto.limit ?? 20 });
  }

  @Get(":id")
  @ApiOperation({ summary: "Read ingestion job status and counts" })
  @ApiOkResponse({ type: IngestionJobResponseDto })
  @ApiNotFoundResponse({ description: "Ingestion job not found" })
  get(@Param("id", new ParseUUIDPipe()) id: string) {
    return this.jobs.get(id);
  }
}
