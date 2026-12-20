import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TripIdParamDto } from '../trips/dto/trip-id-param.dto';
import { UserResponseDto } from '../users/dto/user-response.dto';
import { CreateExpenseDto } from './dto/create-expense.dto';
import {
  ExpenseListResponseDto,
  ExpenseResponseDto,
} from './dto/expense-response.dto';
import { QueryExpenseDto } from './dto/query-expense.dto';
import { ExpensesService } from './expenses.service';

@ApiTags('expenses')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Invalid or missing access token' })
@ApiParam({ name: 'id', description: 'Trip UUID', format: 'uuid' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('trips/:id/expenses')
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Post()
  @ApiOperation({ summary: 'Record an expense for an owned trip' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Stable unique key for this expense request',
    example: 'tokyo-dinner-1',
  })
  @ApiCreatedResponse({ type: ExpenseResponseDto })
  @ApiBadRequestResponse({
    description:
      'Invalid expense input, operation key or unsupported exchange rate',
  })
  @ApiNotFoundResponse({ description: 'Trip not found' })
  @ApiConflictResponse({
    description: 'Operation key reused with different input',
  })
  @ApiBadGatewayResponse({
    description: 'Invalid response from the exchange-rate provider',
  })
  @ApiServiceUnavailableResponse({
    description: 'Exchange-rate provider temporarily unavailable',
  })
  create(
    @CurrentUser() user: UserResponseDto,
    @Param() params: TripIdParamDto,
    @Body() dto: CreateExpenseDto,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<ExpenseResponseDto> {
    return this.expensesService.createExpense(user.id, params.id, dto, key);
  }

  @Get()
  @ApiOperation({ summary: 'List expenses of an owned trip' })
  @ApiOkResponse({ type: ExpenseListResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid expense filters or trip ID' })
  @ApiNotFoundResponse({ description: 'Trip or expense cursor not found' })
  list(
    @CurrentUser() user: UserResponseDto,
    @Param() params: TripIdParamDto,
    @Query() query: QueryExpenseDto,
  ): Promise<ExpenseListResponseDto> {
    return this.expensesService.listExpenses(user.id, params.id, query);
  }
}
