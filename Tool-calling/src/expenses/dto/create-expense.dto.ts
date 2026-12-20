import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { DATE_PATTERN, MONEY_PATTERN } from '../../common/domain/domain-values';
import { ExpenseCategory } from '../../generated/prisma/client';

export class CreateExpenseDto {
  @ApiProperty({
    description: 'Expense category',
    enum: ExpenseCategory,
    example: ExpenseCategory.FOOD,
  })
  @IsEnum(ExpenseCategory)
  category!: ExpenseCategory;

  @ApiProperty({
    description: 'Expense description',
    example: 'Dinner',
    maxLength: 500,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description!: string;

  @ApiProperty({
    description: 'Original positive amount as a decimal string',
    example: '12000',
    type: String,
  })
  @IsString()
  @Matches(MONEY_PATTERN)
  amount!: string;

  @ApiProperty({ description: 'Original ISO 4217 currency', example: 'JPY' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @Matches(/^[A-Z]{3}$/)
  currency!: string;

  @ApiProperty({
    description: 'Expense calendar date for historical conversion',
    example: '2026-12-18',
    format: 'date',
  })
  @Matches(DATE_PATTERN)
  @IsDateString({ strict: true })
  expenseDate!: string;
}
