import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator.js';
import { ChatService } from './chat.service.js';
import { ChatRequestDto } from './dto/chat-request.dto.js';
import { ChatResponseDto } from './dto/chat-response.dto.js';

@ApiTags('chat')
@Public()
@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Ask the public API agent a question' })
  @ApiOkResponse({ type: ChatResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid message' })
  @ApiServiceUnavailableResponse({
    description: 'Model or MCP service is unavailable',
  })
  chat(@Body() input: ChatRequestDto): Promise<ChatResponseDto> {
    return this.chatService.chat(input.message);
  }
}
