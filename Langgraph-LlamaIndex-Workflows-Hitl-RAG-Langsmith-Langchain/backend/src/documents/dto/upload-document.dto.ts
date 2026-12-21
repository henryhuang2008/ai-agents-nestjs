import { ApiProperty } from "@nestjs/swagger";
import { IsBase64, IsString, MaxLength, MinLength } from "class-validator";

export class UploadDocumentDto {
  @ApiProperty({ example: "security-policy.md", description: "Original Markdown, text or PDF filename" })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  filename!: string;

  @ApiProperty({ example: "IyBTZWN1cml0eSBwb2xpY3k=", description: "Base64 encoded document bytes" })
  @IsBase64()
  @MaxLength(14_000_000)
  contentBase64!: string;
}

export class UploadDocumentResponseDto {
  @ApiProperty({ example: "df914be0-9907-4188-8206-fbb7ddcb8e54", description: "Ingestion job ID" })
  jobId!: string;
}
