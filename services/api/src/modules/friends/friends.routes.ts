import { Router, type Router as ExpressRouter } from 'express';
import {
  blockUserSchema,
  reportContentSchema,
  sendFriendRequestSchema,
} from '@flickfusion/validation';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import {
  acceptRequestHandler,
  blockUserHandler,
  friendActivityHandler,
  listBlockedHandler,
  listFriendsHandler,
  listRequestsHandler,
  rejectRequestHandler,
  removeFriendHandler,
  reportHandler,
  searchUsersHandler,
  sendRequestHandler,
  unblockUserHandler,
} from './friends.controller.js';

export const friendsRouter: ExpressRouter = Router();

friendsRouter.get('/search', authenticate, searchUsersHandler);
friendsRouter.get('/requests', authenticate, listRequestsHandler);
friendsRouter.post('/requests', authenticate, validateBody(sendFriendRequestSchema), sendRequestHandler);
friendsRouter.post('/requests/:id/accept', authenticate, acceptRequestHandler);
friendsRouter.post('/requests/:id/reject', authenticate, rejectRequestHandler);
friendsRouter.get('/blocked', authenticate, listBlockedHandler);
friendsRouter.post('/block', authenticate, validateBody(blockUserSchema), blockUserHandler);
friendsRouter.delete('/block/:targetUserId', authenticate, unblockUserHandler);
friendsRouter.post('/report', authenticate, validateBody(reportContentSchema), reportHandler);
friendsRouter.get('/activity', authenticate, friendActivityHandler);
friendsRouter.get('/', authenticate, listFriendsHandler);
friendsRouter.delete('/:friendUserId', authenticate, removeFriendHandler);
