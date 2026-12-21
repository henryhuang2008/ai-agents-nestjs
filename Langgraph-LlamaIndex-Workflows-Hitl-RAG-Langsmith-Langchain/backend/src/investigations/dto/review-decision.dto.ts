import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { ApprovalAction } from "@prisma/client";
import { IsEnum, IsInt, IsOptional, IsString, MaxLength, Min } from "class-validator";

export class ReviewDecisionDto {
  @ApiProperty({ enum: ApprovalAction, example: ApprovalAction.APPROVE, description: "Reviewer action" })
  @IsEnum(ApprovalAction)
  action!: ApprovalAction;

  @ApiProperty({ example: 1, description: "Exact proposal version being reviewed" })
  @IsInt()
  @Min(1)
  proposalVersion!: number;

  @ApiPropertyOptional({ example: "Please add a rollback step", description: "Required for revise and reject" })
  @IsOptional()
  @IsString()
  @MaxLength(2_000)
  comment?: string;
}

export class AuditEventDto {
  @ApiProperty({ example: "a99d8d48-4d43-4e4e-824e-e71bcc7327f1", description: "Audit event ID" })
  id!: string;

  @ApiProperty({ example: "PROPOSAL_APPROVE", description: "Event type" })
  type!: string;

  @ApiPropertyOptional({ example: "c09a052a-149c-4eca-8634-1cbf632b5579", nullable: true, description: "Reviewer ID" })
  actorId!: string | null;

  @ApiPropertyOptional({ example: { proposalVersion: 1 }, nullable: true, description: "Decision details" })
  details!: unknown;

  @ApiProperty({ example: "2026-12-21T08:00:00.000Z", description: "Event time" })
  createdAt!: Date;
}
