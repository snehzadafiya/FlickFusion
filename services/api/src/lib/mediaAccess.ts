import { prisma } from './prisma.js';

interface WatchRoomDelegate {
  findFirst?: (args: Record<string, unknown>) => Promise<{ id: string } | null>;
  findMany?: (args: Record<string, unknown>) => Promise<Array<{ mediaId: string | null }>>;
}

function getWatchRoomDelegate(): WatchRoomDelegate | undefined {
  return (prisma as unknown as { watchRoom?: WatchRoomDelegate }).watchRoom;
}

/**
 * Checks whether a user currently hosts or actively participates in a non-ended
 * watch party room screening the given media item.
 */
export async function hasActiveWatchPartyAccess(
  userId: string,
  mediaId: string,
): Promise<boolean> {
  const watchRoom = getWatchRoomDelegate();
  if (!watchRoom?.findFirst) return false;

  const room = await watchRoom.findFirst({
    where: {
      mediaId,
      status: { in: ['ACTIVE', 'SCHEDULED'] },
      OR: [
        { hostId: userId },
        { participants: { some: { userId, leftAt: null } } },
      ],
    },
    select: { id: true },
  });

  return Boolean(room);
}

/**
 * Lists distinct media IDs currently bound to active or scheduled watch parties
 * where the user is host or an active participant.
 */
export async function listActiveWatchPartyMediaIds(userId: string): Promise<string[]> {
  const watchRoom = getWatchRoomDelegate();
  if (!watchRoom?.findMany) return [];

  const rooms = await watchRoom.findMany({
    where: {
      mediaId: { not: null },
      status: { in: ['ACTIVE', 'SCHEDULED'] },
      OR: [
        { hostId: userId },
        { participants: { some: { userId, leftAt: null } } },
      ],
    },
    select: { mediaId: true },
    take: 50,
  });

  return Array.from(
    new Set(rooms.map((r) => r.mediaId).filter((id): id is string => Boolean(id))),
  );
}

/**
 * Authorizes media read, subtitle, and AI assistant/search access for the owner,
 * public media viewers, or active watch party participants.
 */
export async function canUserViewMedia(
  userId: string,
  media: { id: string; ownerId: string; isPrivate: boolean },
): Promise<boolean> {
  if (media.ownerId === userId || !media.isPrivate) {
    return true;
  }
  return hasActiveWatchPartyAccess(userId, media.id);
}
