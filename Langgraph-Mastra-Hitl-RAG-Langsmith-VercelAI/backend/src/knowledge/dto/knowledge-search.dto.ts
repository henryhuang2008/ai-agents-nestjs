import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";
import { type DocumentKind } from "@copilot/shared";

const sourceNames = ["nvd", "cisa-kev", "file"] as const;
const documentKinds = ["nvd", "cisa-kev", "markdown", "text", "pdf"] as const;

export class KnowledgeSearchDto {
  @ApiProperty({ example: "CVE-2021-44228 log4j remediation", description: "Text to search for" })
  @IsString()
  @Matches(/\S/, { message: "query must contain searchable text" })
  @MaxLength(500)
  query!: string;

  @ApiPropertyOptional({ example: 5, default: 5, minimum: 1, maximum: 20, description: "Maximum evidence chunks" })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;

  @ApiPropertyOptional({ enum: sourceNames, example: "file", description: "Restrict to an ingestion source" })
  @IsOptional()
  @IsIn(sourceNames)
  source?: "nvd" | "cisa-kev" | "file";

  @ApiPropertyOptional({ enum: documentKinds, example: "markdown", description: "Restrict to a document type" })
  @IsOptional()
  @IsIn(documentKinds)
  type?: DocumentKind;

  @ApiPropertyOptional({ example: "CVE-2021-44228", description: "Restrict to chunks mentioning this CVE" })
  @IsOptional()
  @Matches(/^CVE-\d{4}-\d{4,}$/i)
  cveId?: string;
}

export class KnowledgeEvidenceDto {
  @ApiProperty({ example: "7553d00a-ae1e-48be-af7b-83971889e779", description: "Stable chunk evidence ID" })
  id!: string;

  @ApiProperty({ example: "Log4j remediation", description: "Document title" })
  title!: string;

  @ApiProperty({ example: "Patch affected systems", description: "Indexed chunk text" })
  text!: string;

  @ApiProperty({ example: "file", description: "Ingestion source" })
  source!: string;

  @ApiProperty({ example: "markdown", description: "Document type" })
  type!: DocumentKind;

  @ApiProperty({ example: "log4j-runbook.md", description: "Source document identifier" })
  externalId!: string;

  @ApiProperty({ example: "d11c8cf4-306f-433b-bb25-8d59d6baf919", description: "Document ID" })
  documentId!: string;

  @ApiProperty({ example: "a04a5e90-d352-423c-8918-994392958dd7", description: "Published version ID" })
  versionId!: string;

  @ApiProperty({ example: 1, description: "Published version number" })
  version!: number;

  @ApiPropertyOptional({ example: "https://nvd.nist.gov/vuln/detail/CVE-2021-44228", nullable: true, description: "Original URL when available" })
  sourceUrl!: string | null;

  @ApiPropertyOptional({ example: 2, nullable: true, description: "PDF page number when available" })
  page!: number | null;

  @ApiPropertyOptional({ example: "2026-12-21T08:00:00.000Z", nullable: true, description: "Version publication time" })
  publishedAt!: Date | null;

  @ApiProperty({ example: 0.0328, description: "Reciprocal Rank Fusion score" })
  score!: number;

  @ApiPropertyOptional({ example: 1, nullable: true, description: "Semantic candidate rank" })
  vectorRank!: number | null;

  @ApiPropertyOptional({ example: 1, nullable: true, description: "Keyword candidate rank" })
  keywordRank!: number | null;
}
