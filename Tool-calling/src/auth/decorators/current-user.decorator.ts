import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { UserResponseDto } from '../../users/dto/user-response.dto';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): UserResponseDto => {
    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: UserResponseDto }>();
    if (!user) throw new UnauthorizedException();
    return user;
  },
);
