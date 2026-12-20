import { Injectable, NotFoundException } from '@nestjs/common';
import { CursorQueryDto } from '../common/dto/cursor-query.dto';
import { cursorPage } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import {
  conversationMessageSelect,
  toMessageHistory,
} from './history/conversation-records';
import { ConversationResponseDto } from './dto/conversation-response.dto';
import { MessageHistoryPageDto } from './dto/message-history-response.dto';

@Injectable()
export class ConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  createConversation(userId: string): Promise<ConversationResponseDto> {
    return this.prisma.conversation.create({
      data: { userId },
      select: { id: true, createdAt: true, updatedAt: true },
    });
  }

  async assertOwnedConversation(
    userId: string,
    conversationId: string,
  ): Promise<void> {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: conversationId, userId },
      select: { id: true },
    });
    if (!conversation)
      throw new NotFoundException('Conversation was not found');
  }

  async listMessages(
    userId: string,
    conversationId: string,
    query: CursorQueryDto,
  ): Promise<MessageHistoryPageDto> {
    await this.assertOwnedConversation(userId, conversationId);
    const limit = query.limit ?? 20;
    const scope = { conversationId, conversation: { userId } };
    let afterSequence: number | undefined;
    if (query.cursor) {
      const anchor = await this.prisma.message.findFirst({
        where: { ...scope, id: query.cursor },
        select: { sequence: true },
      });
      if (!anchor) throw new NotFoundException('Message cursor was not found');
      afterSequence = anchor.sequence;
    }

    const messages = await this.prisma.message.findMany({
      where: {
        ...scope,
        ...(afterSequence === undefined
          ? {}
          : { sequence: { gt: afterSequence } }),
      },
      orderBy: { sequence: 'asc' },
      take: limit + 1,
      select: conversationMessageSelect,
    });
    const page = cursorPage(messages, limit);
    return {
      items: page.items.map(toMessageHistory),
      nextCursor: page.nextCursor,
    };
  }
}
