import { Body, Controller, Get, HttpCode, Post, UseGuards } from "@nestjs/common";
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { DocumentResponseDto } from "./dto/document-response.dto";
import { UploadDocumentDto, UploadDocumentResponseDto } from "./dto/upload-document.dto";
import { DocumentsService } from "./documents.service";

@ApiTags("documents")
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: "Authentication required" })
@Controller("documents")
@UseGuards(JwtAuthGuard, RolesGuard)
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Post()
  @HttpCode(202)
  @ApiOperation({ summary: "Upload an internal document for indexing" })
  @ApiAcceptedResponse({ type: UploadDocumentResponseDto })
  @ApiBadRequestResponse({ description: "Invalid document" })
  upload(@Body() dto: UploadDocumentDto): Promise<UploadDocumentResponseDto> {
    return this.documents.upload(dto);
  }

  @Get()
  @ApiOperation({ summary: "List active indexed documents" })
  @ApiOkResponse({ type: [DocumentResponseDto] })
  list(): Promise<DocumentResponseDto[]> {
    return this.documents.list();
  }
}
