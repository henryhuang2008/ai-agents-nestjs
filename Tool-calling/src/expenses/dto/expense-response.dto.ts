import { ApiProperty } from '@nestjs/swagger';
import { ExpenseCategory } from '../../generated/prisma/client';

export class ExpenseResponseDto {
  @ApiProperty({
    description: 'Expense UUID',
    example: '12db95f7-1b36-4bc1-aeab-a07931d33fd1',
    format: 'uuid',
  })
  id!: string;

  @ApiProperty({
    description: 'Trip UUID',
    example: '8a05e466-e695-4ca6-afb2-48c47e045fdb',
    format: 'uuid',
  })
  tripId!: string;

  @ApiProperty({
    description: 'Expense category',
    enum: ExpenseCategory,
    example: ExpenseCategory.FOOD,
  })
  category!: ExpenseCategory;

  @ApiProperty({ description: 'Expense description', example: 'Dinner' })
  description!: string;

  @ApiProperty({
    description: 'Original amount as a decimal string',
    example: '12000',
  })
  amount!: string;

  @ApiProperty({ description: 'Original currency', example: 'JPY' })
  currency!: string;

  @ApiProperty({
    description: 'Expense calendar date',
    example: '2026-12-19',
    format: 'date',
  })
  expenseDate!: string;

  @ApiProperty({
    description: 'Converted amount rounded in budget currency',
    example: '78.00',
  })
  convertedAmount!: string;

  @ApiProperty({
    description: 'Trip budget currency used at booking',
    example: 'USD',
  })
  convertedCurrency!: string;

  @ApiProperty({
    description: 'Stored reference rate used for conversion',
    example: '0.0065',
  })
  fxRate!: string;

  @ApiProperty({
    description: 'Effective exchange-rate calendar date',
    example: '2026-12-18',
    format: 'date',
  })
  fxRateDate!: string;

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

export class ExpenseListResponseDto {
  @ApiProperty({
    description: 'Expenses in the current page',
    type: [ExpenseResponseDto],
    example: [],
  })
  items!: ExpenseResponseDto[];

  @ApiProperty({
    description: 'Cursor for the next page or null',
    type: String,
    nullable: true,
    example: null,
  })
  nextCursor!: string | null;
}
