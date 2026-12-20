import type { NextFunction, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import {
  acceptFriendRequest,
  blockUser,
  createModerationReport,
  getFriendActivity,
  listBlockedUsers,
  listFriendRequests,
  listFriends,
  rejectFriendRequest,
  removeFriend,
  searchUsersForFriend,
  sendFriendRequest,
  unblockUser,
} from './friends.service.js';

export async function searchUsersHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const users = await searchUsersForFriend(req.auth.userId, q);
    res.status(200).json({ success: true, data: { users } });
  } catch (err) {
    next(err);
  }
}

export async function listFriendsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const friends = await listFriends(req.auth.userId);
    res.status(200).json({ success: true, data: { friends } });
  } catch (err) {
    next(err);
  }
}

export async function listRequestsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await listFriendRequests(req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function sendRequestHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const request = await sendFriendRequest(req.auth.userId, req.body);
    res.status(201).json({ success: true, data: { request } });
  } catch (err) {
    next(err);
  }
}

export async function acceptRequestHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await acceptFriendRequest(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function rejectRequestHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await rejectFriendRequest(String(req.params.id ?? ''), req.auth.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function removeFriendHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await removeFriend(req.auth.userId, String(req.params.friendUserId ?? ''));
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listBlockedHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const blocked = await listBlockedUsers(req.auth.userId);
    res.status(200).json({ success: true, data: { blocked } });
  } catch (err) {
    next(err);
  }
}

export async function blockUserHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const blocked = await blockUser(req.auth.userId, req.body);
    res.status(200).json({ success: true, data: { blocked } });
  } catch (err) {
    next(err);
  }
}

export async function unblockUserHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await unblockUser(req.auth.userId, String(req.params.targetUserId ?? ''));
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function reportHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const data = await createModerationReport(req.auth.userId, req.body);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function friendActivityHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const activity = await getFriendActivity(req.auth.userId);
    res.status(200).json({ success: true, data: { activity } });
  } catch (err) {
    next(err);
  }
}
