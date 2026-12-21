import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class RemediationTaskDto {
  @ApiProperty({ example: "ced170ba-55bb-46b8-a5f8-7a3cf09486f5", description: "Task ID" })
  id!: string;

  @ApiProperty({ example: "a73f86b0-904f-4499-b9ed-62ab3a0174aa", description: "Investigation ID" })
  investigationId!: string;

  @ApiProperty({ example: "cdb86d91-6d93-48d4-8cee-3330cd31930f", description: "Approved proposal ID" })
  proposalId!: string;

  @ApiProperty({ example: "OPEN", description: "Task status" })
  status!: string;

  @ApiPropertyOptional({ example: "platform", nullable: true, description: "Assigned team or user" })
  assignee!: string | null;

  @ApiProperty({ example: { actions: ["Patch affected systems"] }, description: "Approved proposal content" })
  proposal!: unknown;

  @ApiProperty({ example: "2026-12-21T08:00:00.000Z", description: "Task creation time" })
  createdAt!: Date;
}
