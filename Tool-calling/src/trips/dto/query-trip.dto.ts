import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { CursorQueryDto } from '../../common/dto/cursor-query.dto';
import { TripStatus } from '../trip-status';

export class QueryTripDto extends CursorQueryDto {
  @ApiPropertyOptional({
    description: 'Status based on the destination local date',
    enum: TripStatus,
    example: TripStatus.UPCOMING,
  })
  @IsOptional()
  @IsEnum(TripStatus)
  status?: TripStatus;
}
