import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsISO31661Alpha2,
  IsNotEmpty,
  IsNumber,
  IsString,
  IsTimeZone,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { DATE_PATTERN, MONEY_PATTERN } from '../../common/domain/domain-values';

export class CreateTripDto {
  @ApiProperty({
    description: 'Trip name',
    example: 'Tokyo spring trip',
    maxLength: 120,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiProperty({
    description: 'Resolved destination city',
    example: 'Tokyo',
    maxLength: 160,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  city!: string;

  @ApiProperty({
    description: 'ISO 3166-1 alpha-2 country code',
    example: 'JP',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsISO31661Alpha2()
  countryCode!: string;

  @ApiProperty({
    description: 'Destination latitude',
    example: 35.6895,
    minimum: -90,
    maximum: 90,
  })
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty({
    description: 'Destination longitude',
    example: 139.69171,
    minimum: -180,
    maximum: 180,
  })
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;

  @ApiProperty({
    description: 'Destination IANA timezone',
    example: 'Asia/Tokyo',
    maxLength: 64,
  })
  @IsString()
  @MaxLength(64)
  @IsTimeZone()
  timezone!: string;

  @ApiProperty({
    description: 'First trip calendar date',
    example: '2027-04-15',
    format: 'date',
  })
  @Matches(DATE_PATTERN)
  @IsDateString({ strict: true })
  startDate!: string;

  @ApiProperty({
    description: 'Last trip calendar date (inclusive)',
    example: '2027-04-20',
    format: 'date',
  })
  @Matches(DATE_PATTERN)
  @IsDateString({ strict: true })
  endDate!: string;

  @ApiProperty({
    description: 'Positive budget amount as a decimal string',
    example: '1500.00',
    type: String,
  })
  @IsString()
  @Matches(MONEY_PATTERN)
  budgetAmount!: string;

  @ApiProperty({ description: 'ISO 4217 budget currency', example: 'USD' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @Matches(/^[A-Z]{3}$/)
  budgetCurrency!: string;
}
