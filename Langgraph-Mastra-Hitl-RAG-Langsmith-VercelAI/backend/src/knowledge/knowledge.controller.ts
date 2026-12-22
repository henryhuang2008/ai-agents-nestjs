import { Body, Controller, HttpCode, Post, UseGuards } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { KnowledgeEvidenceDto, KnowledgeSearchDto } from "./dto/knowledge-search.dto";
import { KnowledgeSearchService } from "./knowledge-search.service";

@ApiTags("knowledge")
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: "Authentication required" })
@Controller("knowledge")
@UseGuards(JwtAuthGuard, RolesGuard)
export class KnowledgeController {
  constructor(private readonly searchService: KnowledgeSearchService) {}

  @Post("search")
  @HttpCode(200)
  @ApiOperation({ summary: "Search published knowledge with semantic and keyword ranking" })
  @ApiOkResponse({ type: [KnowledgeEvidenceDto] })
  @ApiBadRequestResponse({ description: "Invalid query or filter" })
  search(@Body() dto: KnowledgeSearchDto): Promise<KnowledgeEvidenceDto[]> {
    return this.searchService.search({
      query: dto.query.trim(),
      limit: dto.limit ?? 5,
      source: dto.source,
      type: dto.type,
      cveId: dto.cveId?.toUpperCase(),
    });
  }
}
