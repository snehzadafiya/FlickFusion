import type {
  FriendActivityItemDto,
  FriendSummaryDto,
  UserSearchResultDto,
} from '@flickfusion/shared-types';
import type {
  BlockUserInput,
  ReportContentInput,
  SendFriendRequestInput,
} from '@flickfusion/validation';
import {
  toBlockedUserDto,
  toCompactUserDto,
  toFriendRequestDto,
  type CompactUserSource,
} from '../../lib/dto.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import {
  compactUserInclude,
  isBlockedBetween,
  normalizeFriendPair,
} from '../../lib/socialGuards.js';
import { notifyUser } from '../notifications/notifications.service.js';

function toFriendSummary(user: CompactUserSource, friendsSince: Date): FriendSummaryDto {
  const compact = toCompactUserDto(user);
  const showPresence = user.preferences?.showOnlineStatus ?? true;
  return {
    ...compact,
    bio: user.profile?.bio ?? null,
    friendsSince: friendsSince.toISOString(),
    lastSeenAt: showPresence && user.profile?.lastSeenAt ? user.profile.lastSeenAt.toISOString() : null,
  };
}

export async function searchUsersForFriend(viewerId: string, rawQuery: string) {
  const query = rawQuery.trim();
  if (!query) {
    return [] as UserSearchResultDto[];
  }

  const [candidates, friendships, requests, blocks] = await Promise.all([
    prisma.user.findMany({
      where: {
        id: { not: viewerId },
        isActive: true,
        deletedAt: null,
        OR: [
          { username: { contains: query, mode: 'insensitive' } },
          { profile: { displayName: { contains: query, mode: 'insensitive' } } },
        ],
      },
      include: compactUserInclude,
      take: 25,
    }),
    prisma.friendship.findMany({
      where: { OR: [{ userAId: viewerId }, { userBId: viewerId }] },
    }),
    prisma.friendRequest.findMany({
      where: {
        status: 'PENDING',
        OR: [{ senderId: viewerId }, { receiverId: viewerId }],
      },
    }),
    prisma.blockedUser.findMany({
      where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
    }),
  ]);

  const friendIds = new Set(
    friendships.map((f) => (f.userAId === viewerId ? f.userBId : f.userAId)),
  );
  const blockedIds = new Set(
    blocks.map((b) => (b.blockerId === viewerId ? b.blockedId : b.blockerId)),
  );

  const results: UserSearchResultDto[] = [];
  for (const user of candidates) {
    const incoming = requests.find((r) => r.senderId === user.id && r.receiverId === viewerId);
    const outgoing = requests.find((r) => r.senderId === viewerId && r.receiverId === user.id);
    results.push({
      ...toCompactUserDto(user),
      isFriend: friendIds.has(user.id),
      incomingRequestId: incoming?.id ?? null,
      outgoingRequestId: outgoing?.id ?? null,
      isBlocked: blockedIds.has(user.id),
    });
  }
  return results;
}

export async function listFriends(userId: string): Promise<FriendSummaryDto[]> {
  const rows = await prisma.friendship.findMany({
    where: { OR: [{ userAId: userId }, { userBId: userId }] },
    include: {
      userA: { include: compactUserInclude },
      userB: { include: compactUserInclude },
    },
    orderBy: { createdAt: 'desc' },
  });

  return rows.map((row) => {
    const peer = row.userAId === userId ? row.userB : row.userA;
    return toFriendSummary(peer, row.createdAt);
  });
}

export async function listFriendRequests(userId: string) {
  const [incoming, outgoing] = await Promise.all([
    prisma.friendRequest.findMany({
      where: { receiverId: userId, status: 'PENDING' },
      include: {
        sender: { include: compactUserInclude },
        receiver: { include: compactUserInclude },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.friendRequest.findMany({
      where: { senderId: userId, status: 'PENDING' },
      include: {
        sender: { include: compactUserInclude },
        receiver: { include: compactUserInclude },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  return {
    incoming: incoming.map(toFriendRequestDto),
    outgoing: outgoing.map(toFriendRequestDto),
  };
}

export async function sendFriendRequest(senderId: string, input: SendFriendRequestInput) {
  const target = input.targetUserId
    ? await prisma.user.findUnique({
        where: { id: input.targetUserId },
        include: compactUserInclude,
      })
    : await prisma.user.findFirst({
        where: { username: input.username!.toLowerCase() },
        include: compactUserInclude,
      });

  if (!target || target.deletedAt || !target.isActive) {
    throw new NotFoundError('User not found');
  }
  if (target.id === senderId) {
    throw new BadRequestError('You cannot send a friend request to yourself', 'SELF_REQUEST');
  }
  if (await isBlockedBetween(senderId, target.id)) {
    throw new ForbiddenError('Cannot send friend request due to block settings');
  }
  if (target.preferences && !target.preferences.allowFriendRequests) {
    throw new ForbiddenError('This user is not accepting friend requests');
  }

  const [userAId, userBId] = normalizeFriendPair(senderId, target.id);
  const existingFriend = await prisma.friendship.findUnique({
    where: { userAId_userBId: { userAId, userBId } },
  });
  if (existingFriend) {
    throw new ConflictError('You are already friends with this user', 'ALREADY_FRIENDS');
  }

  const reciprocal = await prisma.friendRequest.findFirst({
    where: { senderId: target.id, receiverId: senderId, status: 'PENDING' },
  });

  if (reciprocal) {
    const reqRow = await prisma.$transaction(async (tx) => {
      const updated = await tx.friendRequest.update({
        where: { id: reciprocal.id },
        data: { status: 'ACCEPTED' },
        include: {
          sender: { include: compactUserInclude },
          receiver: { include: compactUserInclude },
        },
      });
      await tx.friendship.upsert({
        where: { userAId_userBId: { userAId, userBId } },
        update: {},
        create: { userAId, userBId },
      });
      return updated;
    });
    void notifyUser({
      userId: target.id,
      type: 'FRIEND_ACCEPTED',
      title: 'Friend Request Accepted',
      body: `${reqRow.receiver.profile?.displayName ?? reqRow.receiver.username} accepted your friend request.`,
      payload: { friendUserId: senderId },
    });
    return toFriendRequestDto(reqRow);
  }

  const existing = await prisma.friendRequest.findUnique({
    where: { senderId_receiverId: { senderId, receiverId: target.id } },
  });

  if (existing && existing.status === 'PENDING') {
    throw new ConflictError('Friend request already sent', 'REQUEST_PENDING');
  }

  const reqRow = existing
    ? await prisma.friendRequest.update({
        where: { id: existing.id },
        data: { status: 'PENDING' },
        include: {
          sender: { include: compactUserInclude },
          receiver: { include: compactUserInclude },
        },
      })
    : await prisma.friendRequest.create({
        data: { senderId, receiverId: target.id, status: 'PENDING' },
        include: {
          sender: { include: compactUserInclude },
          receiver: { include: compactUserInclude },
        },
      });

  void notifyUser({
    userId: target.id,
    type: 'FRIEND_REQUEST',
    title: 'New Friend Request',
    body: `${reqRow.sender.profile?.displayName ?? reqRow.sender.username} (@${reqRow.sender.username}) sent you a friend request.`,
    payload: { requestId: reqRow.id, senderId },
  });

  return toFriendRequestDto(reqRow);
}

export async function acceptFriendRequest(requestId: string, userId: string) {
  const reqRow = await prisma.friendRequest.findUnique({
    where: { id: requestId },
    include: {
      sender: { include: compactUserInclude },
      receiver: { include: compactUserInclude },
    },
  });

  if (!reqRow) {
    throw new NotFoundError('Friend request not found');
  }
  if (reqRow.receiverId !== userId) {
    throw new ForbiddenError('Only the recipient can accept this friend request');
  }
  if (reqRow.status !== 'PENDING') {
    throw new BadRequestError('Friend request is no longer pending', 'REQUEST_NOT_PENDING');
  }

  const [userAId, userBId] = normalizeFriendPair(reqRow.senderId, reqRow.receiverId);
  const friendship = await prisma.$transaction(async (tx) => {
    await tx.friendRequest.update({
      where: { id: requestId },
      data: { status: 'ACCEPTED' },
    });
    return tx.friendship.upsert({
      where: { userAId_userBId: { userAId, userBId } },
      update: {},
      create: { userAId, userBId },
    });
  });

  void notifyUser({
    userId: reqRow.senderId,
    type: 'FRIEND_ACCEPTED',
    title: 'Friend Request Accepted',
    body: `${reqRow.receiver.profile?.displayName ?? reqRow.receiver.username} (@${reqRow.receiver.username}) accepted your friend request.`,
    payload: { friendUserId: reqRow.receiverId },
  });

  return {
    accepted: true,
    friend: toFriendSummary(reqRow.sender, friendship.createdAt),
  };
}

export async function rejectFriendRequest(requestId: string, userId: string) {
  const reqRow = await prisma.friendRequest.findUnique({ where: { id: requestId } });
  if (!reqRow) {
    throw new NotFoundError('Friend request not found');
  }
  if (reqRow.receiverId !== userId && reqRow.senderId !== userId) {
    throw new ForbiddenError('You cannot modify this friend request');
  }
  if (reqRow.status !== 'PENDING') {
    throw new BadRequestError('Friend request is no longer pending', 'REQUEST_NOT_PENDING');
  }

  await prisma.friendRequest.update({
    where: { id: requestId },
    data: { status: reqRow.senderId === userId ? 'CANCELLED' : 'REJECTED' },
  });

  return { rejected: true };
}

export async function removeFriend(userId: string, friendUserId: string) {
  const [userAId, userBId] = normalizeFriendPair(userId, friendUserId);
  const res = await prisma.friendship.deleteMany({
    where: { userAId, userBId },
  });
  if (res.count === 0) {
    throw new NotFoundError('Friendship not found');
  }
  return { removed: true };
}

export async function listBlockedUsers(userId: string) {
  const rows = await prisma.blockedUser.findMany({
    where: { blockerId: userId },
    include: { blocked: { include: compactUserInclude } },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(toBlockedUserDto);
}

export async function blockUser(blockerId: string, input: BlockUserInput) {
  if (input.targetUserId === blockerId) {
    throw new BadRequestError('You cannot block yourself', 'SELF_BLOCK');
  }

  const target = await prisma.user.findUnique({
    where: { id: input.targetUserId },
    include: compactUserInclude,
  });
  if (!target || target.deletedAt) {
    throw new NotFoundError('User not found');
  }

  const [userAId, userBId] = normalizeFriendPair(blockerId, input.targetUserId);
  const row = await prisma.$transaction(async (tx) => {
    await tx.friendship.deleteMany({ where: { userAId, userBId } });
    await tx.friendRequest.deleteMany({
      where: {
        OR: [
          { senderId: blockerId, receiverId: input.targetUserId },
          { senderId: input.targetUserId, receiverId: blockerId },
        ],
      },
    });
    return tx.blockedUser.upsert({
      where: { blockerId_blockedId: { blockerId, blockedId: input.targetUserId } },
      update: { reason: input.reason ?? null },
      create: {
        blockerId,
        blockedId: input.targetUserId,
        reason: input.reason ?? null,
      },
      include: { blocked: { include: compactUserInclude } },
    });
  });

  return toBlockedUserDto(row);
}

export async function unblockUser(blockerId: string, targetUserId: string) {
  await prisma.blockedUser.deleteMany({
    where: { blockerId, blockedId: targetUserId },
  });
  return { unblocked: true };
}

export async function createModerationReport(reporterId: string, input: ReportContentInput) {
  const report = await prisma.report.create({
    data: {
      reporterId,
      targetUserId: input.targetUserId ?? null,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      details: input.details ?? null,
    },
  });
  return { reportId: report.id };
}

export async function getFriendActivity(userId: string): Promise<FriendActivityItemDto[]> {
  const friends = await listFriends(userId);
  const friendIds = friends.map((f) => f.id);
  if (friendIds.length === 0) return [];

  const historyRows = await prisma.watchHistory.findMany({
    where: {
      userId: { in: friendIds },
      user: {
        preferences: { showWatchHistory: true },
      },
      media: {
        isPrivate: false,
      },
    },
    include: {
      user: { include: compactUserInclude },
      media: {
        select: { id: true, title: true, thumbnailUrl: true, durationSec: true },
      },
    },
    orderBy: { lastWatched: 'desc' },
    take: 15,
  });

  return historyRows.map((row) => ({
    friend: toCompactUserDto(row.user),
    media: row.media,
    positionSec: row.positionSec,
    lastWatched: row.lastWatched.toISOString(),
  }));
}
