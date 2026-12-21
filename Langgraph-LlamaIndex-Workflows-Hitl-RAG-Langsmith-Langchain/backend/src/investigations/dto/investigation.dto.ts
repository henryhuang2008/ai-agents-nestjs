import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsString, Matches } from "class-validator";

export class CreateInvestigationDto {
  @ApiProperty({ example: "CVE-2021-44228", description: "CVE identifier to investigate" })
  @IsString()
  @Matches(/^CVE-\d{4}-\d{4,}$/)
  cveId!: string;
}

export class InvestigationDetailDto {
  @ApiProperty({ example: "3379800d-011c-45eb-9156-d13c4ad5ab18", description: "Investigation ID" })
  id!: string;

  @ApiProperty({ example: "CVE-2021-44228", description: "Investigated CVE" })
  cveId!: string;

  @ApiProperty({ example: "AWAITING_REVIEW", description: "Investigation status" })
  status!: string;

  @ApiProperty({ example: "3379800d-011c-45eb-9156-d13c4ad5ab18", description: "Graph thread ID reserved for durable review" })
  threadId!: string;

  @ApiPropertyOptional({ description: "Public and internal evidence with retrieval errors", nullable: true, example: { public: [], knowledge: [], errors: [] } })
  evidence!: unknown;

  @ApiPropertyOptional({ description: "Asset impact findings and deterministic risk", nullable: true, example: { assets: [], risk: null, errors: [] } })
  findings!: unknown;

  @ApiPropertyOptional({ description: "Latest validated structured proposal", nullable: true, example: null })
  proposal!: unknown;

  @ApiProperty({ example: "2026-12-21T08:00:00.000Z", description: "Creation time" })
  createdAt!: Date;

  @ApiProperty({ example: "2026-12-21T08:00:00.000Z", description: "Last update time" })
  updatedAt!: Date;
}
