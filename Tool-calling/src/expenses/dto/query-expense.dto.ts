import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsOptional, Matches } from 'class-validator';
import { DATE_PATTERN } from '../../common/domain/domain-values';
import { CursorQueryDto } from '../../common/dto/cursor-query.dto';
import { ExpenseCategory } from '../../generated/prisma/client';

export class QueryExpenseDto extends CursorQueryDto {
  @ApiPropertyOptional({
    description: 'Filter by expense category',
    enum: ExpenseCategory,
    example: ExpenseCategory.FOOD,
  })
  @IsOptional()
  @IsEnum(ExpenseCategory)
  category?: ExpenseCategory;

  @ApiPropertyOptional({
    description: 'Include expenses from this date',
    example: '2026-12-01',
    format: 'date',
  })
  @IsOptional()
  @Matches(DATE_PATTERN)
  @IsDateString({ strict: true })
  startDate?: string;

  @ApiPropertyOptional({
    description: 'Include expenses through this date',
    example: '2026-12-19',
    format: 'date',
  })
  @IsOptional()
  @Matches(DATE_PATTERN)
  @IsDateString({ strict: true })
  endDate?: string;
}
