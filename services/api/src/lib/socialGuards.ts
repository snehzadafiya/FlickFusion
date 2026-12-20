import { prisma } from './prisma.js';

export const compactUserInclude = {
  profile: true,
  preferences: true,
} as const;

export function normalizeFriendPair(userId1: string, userId2: string): [string, string] {
  return userId1 < userId2 ? [userId1, userId2] : [userId2, userId1];
}

export async function isBlockedBetween(userIdA: string, userIdB: string): Promise<boolean> {
  if (userIdA === userIdB) return false;
  const block = await prisma.blockedUser.findFirst({
    where: {
      OR: [
        { blockerId: userIdA, blockedId: userIdB },
        { blockerId: userIdB, blockedId: userIdA },
      ],
    },
    select: { id: true },
  });
  return Boolean(block);
}

export async function areFriends(userIdA: string, userIdB: string): Promise<boolean> {
  const [userAId, userBId] = normalizeFriendPair(userIdA, userIdB);
  const row = await prisma.friendship.findUnique({
    where: { userAId_userBId: { userAId, userBId } },
    select: { id: true },
  });
  return Boolean(row);
}
