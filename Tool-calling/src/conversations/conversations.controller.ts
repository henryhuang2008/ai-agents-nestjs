import { Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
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
import { CursorQueryDto } from '../common/dto/cursor-query.dto';
import { UserResponseDto } from '../users/dto/user-response.dto';
import { ConversationsService } from './conversations.service';
import { ConversationIdParamDto } from './dto/conversation-id-param.dto';
import { ConversationResponseDto } from './dto/conversation-response.dto';
import { MessageHistoryPageDto } from './dto/message-history-response.dto';

@ApiTags('conversations')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Invalid or missing access token' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversationsService: ConversationsService) {}

  @Post()
  @ApiOperation({ summary: 'Start an owned conversation' })
  @ApiCreatedResponse({ type: ConversationResponseDto })
  create(
    @CurrentUser() user: UserResponseDto,
  ): Promise<ConversationResponseDto> {
    return this.conversationsService.createConversation(user.id);
  }

  @Get(':id/messages')
  @ApiOperation({
    summary: 'Read owned conversation history in sequence order',
  })
  @ApiParam({ name: 'id', description: 'Conversation UUID', format: 'uuid' })
  @ApiOkResponse({ type: MessageHistoryPageDto })
  @ApiBadRequestResponse({
    description: 'Invalid conversation ID or pagination query',
  })
  @ApiNotFoundResponse({
    description: 'Conversation or message cursor not found',
  })
  messages(
    @CurrentUser() user: UserResponseDto,
    @Param() params: ConversationIdParamDto,
    @Query() query: CursorQueryDto,
  ): Promise<MessageHistoryPageDto> {
    return this.conversationsService.listMessages(user.id, params.id, query);
  }
}
