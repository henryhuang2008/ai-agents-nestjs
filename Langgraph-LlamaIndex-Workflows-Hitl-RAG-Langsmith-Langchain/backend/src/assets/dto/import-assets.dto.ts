import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Criticality, Environment } from "@prisma/client";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from "class-validator";

export class InstalledSoftwareDto {
  @ApiProperty({ example: "log4j-core", description: "Installed software name" })
  @IsString()
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({ example: "2.14.1", description: "Installed version when known" })
  @IsOptional()
  @IsString()
  version?: string;

  @ApiPropertyOptional({ example: "maven", description: "Package ecosystem" })
  @IsOptional()
  @IsString()
  ecosystem?: string;
}

export class AssetInputDto {
  @ApiProperty({ example: "prod-api-01", description: "Unique asset name" })
  @IsString()
  @MaxLength(200)
  name!: string;

  @ApiProperty({ enum: Environment, example: Environment.PRODUCTION, description: "Deployment environment" })
  @IsEnum(Environment)
  environment!: Environment;

  @ApiProperty({ enum: Criticality, example: Criticality.HIGH, description: "Business criticality" })
  @IsEnum(Criticality)
  criticality!: Criticality;

  @ApiPropertyOptional({ example: "platform", description: "Owning team" })
  @IsOptional()
  @IsString()
  owner?: string;

  @ApiProperty({ type: [InstalledSoftwareDto], description: "Installed software inventory" })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InstalledSoftwareDto)
  software!: InstalledSoftwareDto[];
}

export class ImportAssetsDto {
  @ApiProperty({ type: [AssetInputDto], description: "Assets to upsert" })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1_000)
  @ValidateNested({ each: true })
  @Type(() => AssetInputDto)
  assets!: AssetInputDto[];
}
