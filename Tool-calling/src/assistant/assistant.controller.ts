import {
  Body,
  Controller,
  Headers,
  Param,
  Post,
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
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ConversationIdParamDto } from '../conversations/dto/conversation-id-param.dto';
import { SendMessageDto } from '../conversations/dto/send-message.dto';
import { SendMessageResponseDto } from '../conversations/dto/send-message-response.dto';
import { UserResponseDto } from '../users/dto/user-response.dto';
import { AssistantService } from './assistant.service';

@ApiTags('conversations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('conversations')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Post(':id/messages')
  @ApiOperation({ summary: 'Send a message and run the travel assistant' })
  @ApiParam({ name: 'id', description: 'Conversation UUID', format: 'uuid' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique key for this message, reused on retry',
  })
  @ApiCreatedResponse({ type: SendMessageResponseDto })
  @ApiBadRequestResponse({
    description: 'Invalid message, conversation ID or idempotency key',
  })
  @ApiUnauthorizedResponse({ description: 'Invalid or missing access token' })
  @ApiNotFoundResponse({ description: 'Owned conversation was not found' })
  @ApiConflictResponse({
    description: 'Conflicting key or active conversation turn',
  })
  @ApiBadGatewayResponse({ description: 'Invalid assistant response' })
  @ApiServiceUnavailableResponse({ description: 'DeepSeek is unavailable' })
  send(
    @CurrentUser() user: UserResponseDto,
    @Param() params: ConversationIdParamDto,
    @Body() dto: SendMessageDto,
    @Headers('idempotency-key') key: string,
  ): Promise<SendMessageResponseDto> {
    return this.assistant.sendMessage(user.id, params.id, dto, key);
  }
}
