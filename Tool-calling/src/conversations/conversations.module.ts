import { Module } from '@nestjs/common';
import { ConversationTurnsService } from './turns/conversation-turns.service';
import { ConversationsController } from './conversations.controller';
import { ConversationsService } from './conversations.service';

@Module({
  controllers: [ConversationsController],
  providers: [ConversationsService, ConversationTurnsService],
  exports: [ConversationsService, ConversationTurnsService],
})
export class ConversationsModule {}
