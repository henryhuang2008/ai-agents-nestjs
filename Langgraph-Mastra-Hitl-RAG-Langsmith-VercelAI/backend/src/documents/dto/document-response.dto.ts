import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class DocumentResponseDto {
  @ApiProperty({ example: "df914be0-9907-4188-8206-fbb7ddcb8e54", description: "Document ID" })
  id!: string;

  @ApiProperty({ example: "security-policy.md", description: "Document title" })
  title!: string;

  @ApiProperty({ example: "file", description: "Source name" })
  source!: string;

  @ApiPropertyOptional({ example: "https://nvd.nist.gov/vuln/detail/CVE-2021-44228", description: "Source URL" })
  sourceUrl!: string | null;

  @ApiProperty({ example: 1, description: "Active document version" })
  version!: number;

  @ApiProperty({ example: 3, description: "Searchable chunk count" })
  chunkCount!: number;
}
