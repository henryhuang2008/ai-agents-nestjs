import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, Max, Min } from "class-validator";

export class CreateIngestionJobDto {
  @ApiProperty({ enum: ["nvd", "cisa-kev"], example: "nvd", description: "Public source to synchronize" })
  @IsIn(["nvd", "cisa-kev"])
  source!: "nvd" | "cisa-kev";

  @ApiPropertyOptional({ example: 20, description: "Maximum documents for this job" })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class IngestionJobResponseDto {
  @ApiProperty({ example: "df914be0-9907-4188-8206-fbb7ddcb8e54", description: "Database job ID" })
  id!: string;

  @ApiPropertyOptional({ example: "df914be0-9907-4188-8206-fbb7ddcb8e54", description: "BullMQ job ID" })
  queueJobId!: string | null;

  @ApiProperty({ example: "QUEUED", description: "Current ingestion status" })
  status!: string;

  @ApiProperty({ example: 0, description: "Fetched document count" })
  fetched!: number;

  @ApiProperty({ example: 0, description: "New document count" })
  inserted!: number;

  @ApiProperty({ example: 0, description: "Updated document count" })
  updated!: number;

  @ApiProperty({ example: 0, description: "Unchanged document count" })
  skipped!: number;

  @ApiProperty({ example: 0, description: "Failed document count" })
  failed!: number;

  @ApiPropertyOptional({ example: null, description: "Error summary when failed" })
  error!: string | null;
}
