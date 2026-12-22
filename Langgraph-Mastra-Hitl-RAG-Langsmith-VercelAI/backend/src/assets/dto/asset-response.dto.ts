import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Criticality, Environment } from "@prisma/client";

class SoftwareResponseDto {
  @ApiProperty({ example: "log4j-core", description: "Software name" })
  name!: string;

  @ApiPropertyOptional({ example: "2.14.1", description: "Installed version" })
  version!: string | null;

  @ApiPropertyOptional({ example: "maven", description: "Package ecosystem" })
  ecosystem!: string | null;
}

export class AssetResponseDto {
  @ApiProperty({ example: "a24a929b-fde0-4bce-bcf8-cbb0d5daa0f0", description: "Asset ID" })
  id!: string;

  @ApiProperty({ example: "prod-api-01", description: "Unique asset name" })
  name!: string;

  @ApiProperty({ enum: Environment, example: Environment.PRODUCTION, description: "Deployment environment" })
  environment!: Environment;

  @ApiProperty({ enum: Criticality, example: Criticality.HIGH, description: "Business criticality" })
  criticality!: Criticality;

  @ApiPropertyOptional({ example: "platform", description: "Owning team" })
  owner!: string | null;

  @ApiProperty({ type: [SoftwareResponseDto], description: "Installed software inventory" })
  software!: SoftwareResponseDto[];
}

export class ImportAssetsResponseDto {
  @ApiProperty({ example: 3, description: "Number of imported assets" })
  count!: number;
}
