import type { ConversationDto } from '@flickfusion/shared-types';
import type {
  CreateDirectConversationInput,
  CreateGroupConversationInput,
} from '@flickfusion/validation';
import { toConversationDto } from '../../lib/dto.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { compactUserInclude, isBlockedBetween } from '../../lib/socialGuards.js';

export const messageInclude = {
  sender: { include: compactUserInclude },
  replyTo: { include: { sender: { include: compactUserInclude } } },
  reactions: { include: { user: { select: { username: true } } } },
  receipts: true,
} as const;

export async function assertConversationMember(conversationId: string, userId: string) {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      members: { include: { user: { include: compactUserInclude } } },
      watchRoom: {
        select: {
          id: true,
          hostId: true,
          participants: {
            where: { userId, leftAt: null },
            select: { isMuted: true, role: true },
          },
        },
      },
    },
  });
  if (!conv) {
    throw new NotFoundError('Conversation not found');
  }
  const member = conv.members.find((m) => m.userId === userId);
  if (!member) {
    throw new ForbiddenError('You do not belong to this conversation');
  }
  return { conv, member };
}

async function computeUnreadCount(conversationId: string, userId: string, lastReadAt: Date | null) {
  return prisma.message.count({
    where: {
      conversationId,
      senderId: { not: userId },
      deletedAt: null,
      ...(lastReadAt ? { createdAt: { gt: lastReadAt } } : {}),
    },
  });
}

export async function listUserConversations(userId: string): Promise<ConversationDto[]> {
  const rows = await prisma.conversation.findMany({
    where: {
      type: { in: ['DIRECT', 'GROUP'] },
      members: { some: { userId } },
    },
    include: {
      members: { include: { user: { include: compactUserInclude } } },
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: messageInclude,
      },
    },
    orderBy: { updatedAt: 'desc' },
    take: 50,
  });

  const results: ConversationDto[] = [];
  for (const conv of rows) {
    const me = conv.members.find((m) => m.userId === userId);
    const unread = await computeUnreadCount(conv.id, userId, me?.lastReadAt ?? null);
    results.push(toConversationDto(conv, unread));
  }
  return results;
}

export async function getConversationById(
  conversationId: string,
  userId: string,
): Promise<ConversationDto> {
  await assertConversationMember(conversationId, userId);
  const conv = await prisma.conversation.findUniqueOrThrow({
    where: { id: conversationId },
    include: {
      members: { include: { user: { include: compactUserInclude } } },
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: messageInclude,
      },
    },
  });
  const me = conv.members.find((m) => m.userId === userId);
  const unread = await computeUnreadCount(conv.id, userId, me?.lastReadAt ?? null);
  return toConversationDto(conv, unread);
}

export async function createOrGetDirectConversation(
  userId: string,
  input: CreateDirectConversationInput,
): Promise<ConversationDto> {
  if (input.recipientUserId === userId) {
    throw new BadRequestError('Cannot start a direct conversation with yourself', 'SELF_CHAT');
  }

  const target = await prisma.user.findUnique({
    where: { id: input.recipientUserId },
    select: { id: true, isActive: true, deletedAt: true },
  });
  if (!target || target.deletedAt || !target.isActive) {
    throw new NotFoundError('Recipient user not found');
  }

  if (await isBlockedBetween(userId, target.id)) {
    throw new ForbiddenError('Cannot message a blocked user');
  }

  const existing = await prisma.conversation.findFirst({
    where: {
      type: 'DIRECT',
      AND: [
        { members: { some: { userId } } },
        { members: { some: { userId: target.id } } },
      ],
    },
    include: {
      members: { include: { user: { include: compactUserInclude } } },
      messages: { orderBy: { createdAt: 'desc' }, take: 1, include: messageInclude },
    },
  });

  if (existing && existing.members.length === 2) {
    const me = existing.members.find((m) => m.userId === userId);
    const unread = await computeUnreadCount(existing.id, userId, me?.lastReadAt ?? null);
    return toConversationDto(existing, unread);
  }

  const created = await prisma.conversation.create({
    data: {
      type: 'DIRECT',
      members: {
        create: [
          { userId, isAdmin: true, lastReadAt: new Date() },
          { userId: target.id, isAdmin: false },
        ],
      },
    },
    include: {
      members: { include: { user: { include: compactUserInclude } } },
      messages: { orderBy: { createdAt: 'desc' }, take: 1, include: messageInclude },
    },
  });

  return toConversationDto(created, 0);
}

export async function createGroupConversation(
  userId: string,
  input: CreateGroupConversationInput,
): Promise<ConversationDto> {
  const uniqueMemberIds = Array.from(new Set([userId, ...input.memberIds]));
  for (const peerId of uniqueMemberIds) {
    if (peerId !== userId && (await isBlockedBetween(userId, peerId))) {
      throw new ForbiddenError('Cannot add a blocked user to a group conversation');
    }
  }

  const validUsers = await prisma.user.findMany({
    where: { id: { in: uniqueMemberIds }, isActive: true, deletedAt: null },
    select: { id: true },
  });
  if (validUsers.length < 2) {
    throw new BadRequestError('At least one valid member is required for a group chat');
  }

  const created = await prisma.conversation.create({
    data: {
      type: 'GROUP',
      title: input.title,
      members: {
        create: validUsers.map((u) => ({
          userId: u.id,
          isAdmin: u.id === userId,
          ...(u.id === userId ? { lastReadAt: new Date() } : {}),
        })),
      },
    },
    include: {
      members: { include: { user: { include: compactUserInclude } } },
      messages: { orderBy: { createdAt: 'desc' }, take: 1, include: messageInclude },
    },
  });

  return toConversationDto(created, 0);
}
