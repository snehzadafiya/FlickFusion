import type { NextFunction, Response } from 'express';
import { UnauthorizedError } from '../../lib/errors.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { getPersonalizedRecommendations } from './recommendations.service.js';

export async function listRecommendationsHandler(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    if (!req.auth) throw new UnauthorizedError();
    const rawLimit = Number(req.query.limit ?? 12);
    const limit = Number.isFinite(rawLimit) ? Math.min(30, Math.max(1, rawLimit)) : 12;
    const data = await getPersonalizedRecommendations(req.auth.userId, limit);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
