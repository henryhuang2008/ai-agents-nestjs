import { ApiProperty } from '@nestjs/swagger';
import { ExpenseCategory } from '../../generated/prisma/client';

export class DailyTotalDto {
  @ApiProperty({
    description: 'Expense calendar date',
    example: '2026-12-19',
    format: 'date',
  })
  date!: string;

  @ApiProperty({
    description: 'Spent amount in budget currency',
    example: '78.00',
  })
  amount!: string;
}

export class CategoryTotalDto {
  @ApiProperty({
    description: 'Expense category',
    enum: ExpenseCategory,
    example: ExpenseCategory.FOOD,
  })
  category!: ExpenseCategory;

  @ApiProperty({
    description: 'Spent amount in budget currency',
    example: '78.00',
  })
  amount!: string;
}

export class TripSummaryResponseDto {
  @ApiProperty({
    description: 'Owned trip ID',
    example: '8a05e466-e695-4ca6-afb2-48c47e045fdb',
    format: 'uuid',
  })
  tripId!: string;

  @ApiProperty({
    description: 'Currency of every summary amount',
    example: 'USD',
  })
  budgetCurrency!: string;

  @ApiProperty({ description: 'Original budget', example: '1500.00' })
  budgetAmount!: string;

  @ApiProperty({ description: 'Total recorded spending', example: '78.00' })
  totalSpent!: string;

  @ApiProperty({
    description: 'Budget less total spending (may be negative)',
    example: '1422.00',
  })
  remainingBudget!: string;

  @ApiProperty({
    description: 'Daily spending breakdown',
    type: [DailyTotalDto],
    example: [{ date: '2026-12-19', amount: '78.00' }],
  })
  dailyTotals!: DailyTotalDto[];

  @ApiProperty({
    description: 'Category spending breakdown',
    type: [CategoryTotalDto],
    example: [{ category: 'FOOD', amount: '78.00' }],
  })
  categoryTotals!: CategoryTotalDto[];
}
