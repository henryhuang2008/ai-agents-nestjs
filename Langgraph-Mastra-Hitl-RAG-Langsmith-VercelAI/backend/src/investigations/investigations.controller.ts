import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { CurrentUser, type AuthenticatedUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { CreateInvestigationDto, InvestigationDetailDto } from "./dto/investigation.dto";
import { AuditEventDto, ReviewDecisionDto } from "./dto/review-decision.dto";
import { InvestigationsService } from "./investigations.service";

@ApiTags("investigations")
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: "Authentication required" })
@Controller("investigations")
@UseGuards(JwtAuthGuard, RolesGuard)
export class InvestigationsController {
  constructor(private readonly investigations: InvestigationsService) {}

  @Post()
  @ApiOperation({ summary: "Investigate a CVE and create a reviewable proposal" })
  @ApiCreatedResponse({ type: InvestigationDetailDto })
  @ApiBadRequestResponse({ description: "Invalid CVE identifier" })
  create(@Body() dto: CreateInvestigationDto): Promise<InvestigationDetailDto> {
    return this.investigations.create(dto.cveId);
  }

  @Get(":id")
  @ApiOperation({ summary: "Read evidence, findings and latest proposal" })
  @ApiOkResponse({ type: InvestigationDetailDto })
  @ApiNotFoundResponse({ description: "Investigation not found" })
  get(@Param("id", new ParseUUIDPipe()) id: string): Promise<InvestigationDetailDto> {
    return this.investigations.get(id);
  }

  @Post(":id/decisions")
  @Roles(Role.REVIEWER, Role.ADMIN)
  @ApiOperation({ summary: "Approve, revise, or reject the exact proposal version" })
  @ApiCreatedResponse({ type: InvestigationDetailDto })
  @ApiBadRequestResponse({ description: "Invalid action or missing comment" })
  @ApiForbiddenResponse({ description: "Reviewer or admin role required" })
  @ApiConflictResponse({ description: "Stale or repeated decision" })
  @ApiNotFoundResponse({ description: "Investigation not found" })
  decide(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ReviewDecisionDto,
    @CurrentUser() reviewer: AuthenticatedUser,
  ): Promise<InvestigationDetailDto> {
    return this.investigations.decide(id, dto, reviewer.id);
  }

  @Get(":id/audit-events")
  @ApiOperation({ summary: "List investigation audit events" })
  @ApiOkResponse({ type: [AuditEventDto] })
  @ApiNotFoundResponse({ description: "Investigation not found" })
  auditEvents(@Param("id", new ParseUUIDPipe()) id: string): Promise<AuditEventDto[]> {
    return this.investigations.auditEvents(id);
  }
}
