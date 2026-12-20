import { ApiProperty } from '@nestjs/swagger';
import { TripStatus } from '../trip-status';

export class TripResponseDto {
  @ApiProperty({
    description: 'Trip UUID',
    example: '8a05e466-e695-4ca6-afb2-48c47e045fdb',
    format: 'uuid',
  })
  id!: string;

  @ApiProperty({ description: 'Trip name', example: 'Tokyo spring trip' })
  name!: string;

  @ApiProperty({ description: 'Destination city', example: 'Tokyo' })
  city!: string;

  @ApiProperty({ description: 'Destination country code', example: 'JP' })
  countryCode!: string;

  @ApiProperty({ description: 'Destination latitude', example: 35.6895 })
  latitude!: number;

  @ApiProperty({ description: 'Destination longitude', example: 139.69171 })
  longitude!: number;

  @ApiProperty({
    description: 'Destination IANA timezone',
    example: 'Asia/Tokyo',
  })
  timezone!: string;

  @ApiProperty({
    description: 'First local trip date',
    example: '2027-04-15',
    format: 'date',
  })
  startDate!: string;

  @ApiProperty({
    description: 'Last local trip date (inclusive)',
    example: '2027-04-20',
    format: 'date',
  })
  endDate!: string;

  @ApiProperty({
    description: 'Budget as a decimal string in budget currency',
    example: '1500.00',
  })
  budgetAmount!: string;

  @ApiProperty({ description: 'ISO budget currency', example: 'USD' })
  budgetCurrency!: string;

  @ApiProperty({
    description: 'Derived trip status',
    enum: TripStatus,
    example: TripStatus.UPCOMING,
  })
  status!: TripStatus;

  @ApiProperty({
    description: 'Creation timestamp',
    example: '2026-12-19T12:00:00.000Z',
    type: String,
    format: 'date-time',
  })
  createdAt!: Date;

  @ApiProperty({
    description: 'Last update timestamp',
    example: '2026-12-19T12:00:00.000Z',
    type: String,
    format: 'date-time',
  })
  updatedAt!: Date;
}

export class TripListResponseDto {
  @ApiProperty({
    description: 'Owned trips in the current page',
    type: [TripResponseDto],
    example: [],
  })
  items!: TripResponseDto[];

  @ApiProperty({
    description: 'Cursor for the next page or null',
    type: String,
    nullable: true,
    example: null,
  })
  nextCursor!: string | null;
}
