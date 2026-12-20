import type { NextFunction, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  closeWatchRoom,
  createWatchRoom,
  getRoomStreamAccess,
  getRoomSyncState,
  getWatchRoomById,
  inviteFriendToRoom,
  joinWatchRoom,
  joinWatchRoomByCode,
  leaveWatchRoom,
  listPendingRoomInvitations,
  listPublicRooms,
  listRoomsForUser,
  listUpcomingScheduledRooms,
  lookupRoomByInviteCode,
  muteRoomParticipant,
  removeRoomParticipant,
  respondToRoomInvitation,
  sendScheduledRoomReminders,
  startScheduledWatchRoom,
  transferRoomHost,
  updateRoomMedia,
} from './rooms.service.js';

export async function listRoomsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const rooms = await listRoomsForUser(req.auth.userId);
    res.status(200).json({ success: true, data: { rooms } });
  } catch (err) {
    next(err);
  }
}

export async function listPublicRoomsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const rooms = await listPublicRooms();
    res.status(200).json({ success: true, data: { rooms } });
  } catch (err) {
    next(err);
  }
}

export async function listUpcomingRoomsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const rooms = await listUpcomingScheduledRooms(req.auth.userId);
    res.status(200).json({ success: true, data: { rooms } });
  } catch (err) {
    next(err);
  }
}

export async function getRoomHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const room = await getWatchRoomById(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data: { room } });
  } catch (err) {
    next(err);
  }
}

export async function getRoomByCodeHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const room = await lookupRoomByInviteCode(String(req.params.inviteCode ?? ''));
    res.status(200).json({ success: true, data: { room } });
  } catch (err) {
    next(err);
  }
}

export async function createRoomHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const room = await createWatchRoom(req.auth.userId, req.body);
    res.status(201).json({ success: true, data: { room } });
  } catch (err) {
    next(err);
  }
}

export async function joinRoomHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const room = await joinWatchRoom(String(req.params.id ?? ''), req.auth.userId, req.body);
    res.status(200).json({ success: true, data: { room } });
  } catch (err) {
    next(err);
  }
}

export async function joinRoomByCodeHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const { inviteCode, password } = req.body as { inviteCode?: string; password?: string };
    const room = await joinWatchRoomByCode(inviteCode ?? '', req.auth.userId, password);
    res.status(200).json({ success: true, data: { room } });
  } catch (err) {
    next(err);
  }
}

export async function leaveRoomHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await leaveWatchRoom(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function closeRoomHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await closeWatchRoom(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateRoomMediaHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const room = await updateRoomMedia(
      String(req.params.id ?? ''),
      req.auth.userId,
      String((req.body as { mediaId: string }).mediaId),
    );
    res.status(200).json({ success: true, data: { room } });
  } catch (err) {
    next(err);
  }
}

export async function inviteFriendHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const invitation = await inviteFriendToRoom(
      String(req.params.id ?? ''),
      req.auth.userId,
      String((req.body as { friendUserId: string }).friendUserId),
    );
    res.status(201).json({ success: true, data: { invitation } });
  } catch (err) {
    next(err);
  }
}

export async function listPendingInvitationsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const invitations = await listPendingRoomInvitations(req.auth.userId);
    res.status(200).json({ success: true, data: { invitations } });
  } catch (err) {
    next(err);
  }
}

export async function respondInvitationHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const accept = Boolean((req.body as { accept?: boolean }).accept);
    const data = await respondToRoomInvitation(
      String(req.params.invitationId ?? ''),
      req.auth.userId,
      accept,
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function transferHostHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const room = await transferRoomHost(
      String(req.params.id ?? ''),
      req.auth.userId,
      String((req.body as { newHostUserId: string }).newHostUserId),
    );
    res.status(200).json({ success: true, data: { room } });
  } catch (err) {
    next(err);
  }
}

export async function muteParticipantHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const room = await muteRoomParticipant(
      String(req.params.id ?? ''),
      req.auth.userId,
      String(req.params.targetUserId ?? ''),
      Boolean((req.body as { isMuted: boolean }).isMuted),
    );
    res.status(200).json({ success: true, data: { room } });
  } catch (err) {
    next(err);
  }
}

export async function removeParticipantHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await removeRoomParticipant(
      String(req.params.id ?? ''),
      req.auth.userId,
      String(req.params.targetUserId ?? ''),
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function roomStreamAccessHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await getRoomStreamAccess(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function roomSyncStateHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await getRoomSyncState(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function startScheduledRoomHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const room = await startScheduledWatchRoom(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data: { room } });
  } catch (err) {
    next(err);
  }
}

export async function remindRoomHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await sendScheduledRoomReminders(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
