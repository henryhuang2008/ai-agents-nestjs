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
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserResponseDto } from '../users/dto/user-response.dto';
import { CreateTripDto } from './dto/create-trip.dto';
import { QueryTripDto } from './dto/query-trip.dto';
import { TripIdParamDto } from './dto/trip-id-param.dto';
import { TripListResponseDto, TripResponseDto } from './dto/trip-response.dto';
import { TripSummaryResponseDto } from './dto/trip-summary-response.dto';
import { TripsService } from './trips.service';

@ApiTags('trips')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Invalid or missing access token' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('trips')
export class TripsController {
  constructor(private readonly tripsService: TripsService) {}

  @Post()
  @ApiOperation({ summary: 'Create an owned trip' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Stable unique key for this creation request',
    example: 'tokyo-trip-1',
  })
  @ApiCreatedResponse({ type: TripResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid trip input or operation key' })
  @ApiConflictResponse({
    description: 'Operation key reused with different input',
  })
  create(
    @CurrentUser() user: UserResponseDto,
    @Body() dto: CreateTripDto,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<TripResponseDto> {
    return this.tripsService.createTrip(user.id, dto, key);
  }

  @Get()
  @ApiOperation({
    summary: 'List owned trips with optional status and pagination',
  })
  @ApiOkResponse({ type: TripListResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid query' })
  @ApiNotFoundResponse({ description: 'Trip cursor not found' })
  list(
    @CurrentUser() user: UserResponseDto,
    @Query() query: QueryTripDto,
  ): Promise<TripListResponseDto> {
    return this.tripsService.listTrips(user.id, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read an owned trip' })
  @ApiParam({ name: 'id', description: 'Trip UUID', format: 'uuid' })
  @ApiOkResponse({ type: TripResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid trip ID' })
  @ApiNotFoundResponse({ description: 'Trip not found' })
  get(
    @CurrentUser() user: UserResponseDto,
    @Param() params: TripIdParamDto,
  ): Promise<TripResponseDto> {
    return this.tripsService.getTrip(user.id, params.id);
  }

  @Get(':id/summary')
  @ApiOperation({ summary: 'Calculate an owned trip budget summary' })
  @ApiParam({ name: 'id', description: 'Trip UUID', format: 'uuid' })
  @ApiOkResponse({ type: TripSummaryResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid trip ID' })
  @ApiNotFoundResponse({ description: 'Trip not found' })
  summary(
    @CurrentUser() user: UserResponseDto,
    @Param() params: TripIdParamDto,
  ): Promise<TripSummaryResponseDto> {
    return this.tripsService.getTripSummary(user.id, params.id);
  }
}
