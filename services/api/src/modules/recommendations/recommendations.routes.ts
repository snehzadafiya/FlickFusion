import { Router, type Router as ExpressRouter } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { listRecommendationsHandler } from './recommendations.controller.js';

export const recommendationsRouter: ExpressRouter = Router();

recommendationsRouter.get('/', authenticate, listRecommendationsHandler);
