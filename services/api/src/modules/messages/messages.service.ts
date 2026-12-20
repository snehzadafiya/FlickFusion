import path from 'node:path';
import { SOCKET_EVENTS, type MessageDto } from '@flickfusion/shared-types';
import type {
  EditMessageInput,
  MessageListQuery,
  MessageReactionInput,
  SendMessageInput,
} from '@flickfusion/validation';
import { toMessageDto } from '../../lib/dto.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { isBlockedBetween } from '../../lib/socialGuards.js';
import {
  ATTACHMENT_STORAGE_ABS,
  saveValidatedAttachment,
} from '../../middleware/upload.js';
import { emitToConversation, emitToConversationAndMembers } from '../../realtime/hub.js';
import {
  assertConversationMember,
  messageInclude,
} from '../conversations/conversations.service.js';
import { notifyUser } from '../notifications/notifications.service.js';

export async function listConversationMessages(
  conversationId: string,
  userId: string,
  query: MessageListQuery,
): Promise<{ messages: MessageDto[]; hasMore: boolean }> {
  await assertConversationMember(conversationId, userId);

  const beforeDate = query.before ? new Date(query.before) : undefined;
  const rows = await prisma.message.findMany({
    where: {
      conversationId,
      ...(beforeDate ? { createdAt: { lt: beforeDate } } : {}),
    },
    include: messageInclude,
    orderBy: { createdAt: 'desc' },
    take: query.limit + 1,
  });

  const hasMore = rows.length > query.limit;
  const slice = rows.slice(0, query.limit).reverse();

  return {
    messages: slice.map(toMessageDto),
    hasMore,
  };
}

export async function searchConversationMessages(
  conversationId: string,
  userId: string,
  queryText: string,
  limit = 25,
): Promise<MessageDto[]> {
  await assertConversationMember(conversationId, userId);

  const rows = await prisma.message.findMany({
    where: {
      conversationId,
      deletedAt: null,
      content: { contains: queryText, mode: 'insensitive' },
    },
    include: messageInclude,
    orderBy: { createdAt: 'desc' },
    take: limit,
  });

  return rows.map(toMessageDto);
}

export async function sendConversationMessage(
  conversationId: string,
  senderId: string,
  input: SendMessageInput,
): Promise<MessageDto> {
  const { conv } = await assertConversationMember(conversationId, senderId);

  if (conv.type === 'DIRECT') {
    const peer = conv.members.find((m) => m.userId !== senderId);
    if (peer && (await isBlockedBetween(senderId, peer.userId))) {
      throw new ForbiddenError('Cannot send messages to a blocked user');
    }
  }

  if (conv.type === 'WATCH_ROOM' && conv.watchRoom) {
    const participant = conv.watchRoom.participants[0];
    if (participant?.isMuted) {
      throw new ForbiddenError('You are muted in this watch party');
    }
  }

  if (input.replyToId) {
    const parent = await prisma.message.findUnique({
      where: { id: input.replyToId },
      select: { id: true, conversationId: true },
    });
    if (!parent || parent.conversationId !== conversationId) {
      throw new BadRequestError('Reply target message does not belong to this conversation');
    }
  }

  const now = new Date();
  const created = await prisma.$transaction(async (tx) => {
    const msg = await tx.message.create({
      data: {
        conversationId,
        senderId,
        type: input.type,
        content: input.content,
        attachmentUrl: input.attachmentUrl ?? null,
        replyToId: input.replyToId ?? null,
        receipts: {
          create: conv.members.map((m) => ({
            userId: m.userId,
            deliveredAt: now,
            ...(m.userId === senderId ? { readAt: now } : {}),
          })),
        },
      },
      include: messageInclude,
    });

    await tx.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: now },
    });

    await tx.conversationMember.updateMany({
      where: { conversationId, userId: senderId },
      data: { lastReadAt: now },
    });

    return msg;
  });

  const dto = toMessageDto(created);
  emitToConversationAndMembers(
    conversationId,
    conv.members.map((m) => m.userId),
    SOCKET_EVENTS.CHAT_MESSAGE,
    dto,
  );
  if (conv.type !== 'WATCH_ROOM') {
    for (const member of conv.members) {
      if (member.userId !== senderId) {
        void notifyUser({
          userId: member.userId,
          type: 'MESSAGE',
          title: `Message from ${dto.sender.displayName}`,
          body: dto.content,
          payload: { conversationId, messageId: dto.id, senderId },
        });
      }
    }
  }
  return dto;
}

export async function sendImageAttachmentMessage(
  conversationId: string,
  senderId: string,
  file: Express.Multer.File,
  caption?: string,
  replyToId?: string,
): Promise<MessageDto> {
  await assertConversationMember(conversationId, senderId);
  const fileName = await saveValidatedAttachment(file);
  const attachmentUrl = `/api/messages/attachments/${fileName}`;

  return sendConversationMessage(conversationId, senderId, {
    type: 'IMAGE',
    content: caption?.trim() || 'Shared an image',
    attachmentUrl,
    ...(replyToId ? { replyToId } : {}),
  });
}

export async function editConversationMessage(
  messageId: string,
  userId: string,
  input: EditMessageInput,
): Promise<MessageDto> {
  const existing = await prisma.message.findUnique({ where: { id: messageId } });
  if (!existing) throw new NotFoundError('Message not found');
  const { conv } = await assertConversationMember(existing.conversationId, userId);

  if (existing.senderId !== userId) {
    throw new ForbiddenError('You can only edit your own messages');
  }
  if (existing.deletedAt) {
    throw new BadRequestError('Deleted messages cannot be edited', 'MESSAGE_DELETED');
  }

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: {
      content: input.content,
      editedAt: new Date(),
    },
    include: messageInclude,
  });

  const dto = toMessageDto(updated);
  emitToConversationAndMembers(
    existing.conversationId,
    conv.members.map((m) => m.userId),
    SOCKET_EVENTS.CHAT_EDITED,
    dto,
  );
  return dto;
}

export async function deleteConversationMessage(messageId: string, userId: string) {
  const existing = await prisma.message.findUnique({ where: { id: messageId } });
  if (!existing) throw new NotFoundError('Message not found');
  const { conv, member } = await assertConversationMember(existing.conversationId, userId);

  if (existing.senderId !== userId && !member.isAdmin) {
    throw new ForbiddenError('You do not have permission to delete this message');
  }

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: {
      deletedAt: new Date(),
      content: '[deleted]',
      attachmentUrl: null,
    },
    include: messageInclude,
  });

  const dto = toMessageDto(updated);
  emitToConversationAndMembers(
    existing.conversationId,
    conv.members.map((m) => m.userId),
    SOCKET_EVENTS.CHAT_DELETED,
    {
      conversationId: existing.conversationId,
      messageId,
      message: dto,
    },
  );
  return { deleted: true };
}

export async function toggleMessageReaction(
  messageId: string,
  userId: string,
  input: MessageReactionInput,
): Promise<MessageDto> {
  const existing = await prisma.message.findUnique({ where: { id: messageId } });
  if (!existing) throw new NotFoundError('Message not found');
  const { conv } = await assertConversationMember(existing.conversationId, userId);

  const existingReaction = await prisma.messageReaction.findUnique({
    where: {
      messageId_userId_emoji: {
        messageId,
        userId,
        emoji: input.emoji,
      },
    },
  });

  if (existingReaction) {
    await prisma.messageReaction.delete({ where: { id: existingReaction.id } });
  } else {
    await prisma.messageReaction.create({
      data: {
        messageId,
        userId,
        emoji: input.emoji,
      },
    });
  }

  const updated = await prisma.message.findUniqueOrThrow({
    where: { id: messageId },
    include: messageInclude,
  });

  const dto = toMessageDto(updated);
  emitToConversationAndMembers(
    existing.conversationId,
    conv.members.map((m) => m.userId),
    SOCKET_EVENTS.CHAT_REACTION,
    dto,
  );
  return dto;
}

export async function markConversationRead(conversationId: string, userId: string) {
  await assertConversationMember(conversationId, userId);
  const now = new Date();

  const [, receiptUpdate] = await prisma.$transaction([
    prisma.conversationMember.updateMany({
      where: { conversationId, userId },
      data: { lastReadAt: now },
    }),
    prisma.messageReceipt.updateMany({
      where: {
        userId,
        readAt: null,
        message: { conversationId },
      },
      data: { readAt: now },
    }),
  ]);

  emitToConversation(conversationId, SOCKET_EVENTS.CHAT_READ, {
    conversationId,
    userId,
    readAt: now.toISOString(),
  });

  return { markedCount: receiptUpdate.count };
}

export function resolveSafeAttachmentPath(fileName: string): string {
  if (!/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(fileName)) {
    throw new BadRequestError('Invalid attachment filename', 'INVALID_PATH');
  }
  const abs = path.resolve(ATTACHMENT_STORAGE_ABS, fileName);
  if (!abs.startsWith(ATTACHMENT_STORAGE_ABS + path.sep)) {
    throw new BadRequestError('Invalid attachment path', 'INVALID_PATH');
  }
  return abs;
}
