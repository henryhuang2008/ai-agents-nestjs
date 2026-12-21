import { Body, Controller, Get, Post, UseGuards } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { AssetsService } from "./assets.service";
import { AssetResponseDto, ImportAssetsResponseDto } from "./dto/asset-response.dto";
import { ImportAssetsDto } from "./dto/import-assets.dto";

@ApiTags("assets")
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: "Authentication required" })
@Controller("assets")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AssetsController {
  constructor(private readonly assets: AssetsService) {}

  @Get()
  @ApiOperation({ summary: "List company assets" })
  @ApiOkResponse({ type: [AssetResponseDto] })
  list(): Promise<AssetResponseDto[]> {
    return this.assets.list();
  }

  @Post("import")
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: "Import or update company assets" })
  @ApiCreatedResponse({ type: ImportAssetsResponseDto })
  @ApiBadRequestResponse({ description: "Invalid inventory" })
  @ApiForbiddenResponse({ description: "Admin role required" })
  import(@Body() dto: ImportAssetsDto): Promise<ImportAssetsResponseDto> {
    return this.assets.import(dto.assets);
  }
}
