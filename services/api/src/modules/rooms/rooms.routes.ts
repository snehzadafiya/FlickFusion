import { Router, type Router as ExpressRouter } from 'express';
import {
  createWatchRoomSchema,
  inviteFriendToRoomSchema,
  joinWatchRoomSchema,
  moderateParticipantSchema,
  transferRoomHostSchema,
  updateRoomMediaSchema,
} from '@flickfusion/validation';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import {
  closeRoomHandler,
  createRoomHandler,
  getRoomByCodeHandler,
  getRoomHandler,
  inviteFriendHandler,
  joinRoomByCodeHandler,
  joinRoomHandler,
  leaveRoomHandler,
  listPendingInvitationsHandler,
  listPublicRoomsHandler,
  listRoomsHandler,
  listUpcomingRoomsHandler,
  muteParticipantHandler,
  remindRoomHandler,
  removeParticipantHandler,
  respondInvitationHandler,
  roomStreamAccessHandler,
  roomSyncStateHandler,
  startScheduledRoomHandler,
  transferHostHandler,
  updateRoomMediaHandler,
} from './rooms.controller.js';

export const roomsRouter: ExpressRouter = Router();

roomsRouter.get('/public', authenticate, listPublicRoomsHandler);
roomsRouter.get('/upcoming', authenticate, listUpcomingRoomsHandler);
roomsRouter.get('/invitations/pending', authenticate, listPendingInvitationsHandler);
roomsRouter.post('/invitations/:invitationId/respond', authenticate, respondInvitationHandler);
roomsRouter.post('/join-by-code', authenticate, joinRoomByCodeHandler);
roomsRouter.get('/code/:inviteCode', authenticate, getRoomByCodeHandler);

roomsRouter.get('/', authenticate, listRoomsHandler);
roomsRouter.post('/', authenticate, validateBody(createWatchRoomSchema), createRoomHandler);
roomsRouter.get('/:id', authenticate, getRoomHandler);
roomsRouter.post('/:id/join', authenticate, validateBody(joinWatchRoomSchema), joinRoomHandler);
roomsRouter.post('/:id/leave', authenticate, leaveRoomHandler);
roomsRouter.post('/:id/close', authenticate, closeRoomHandler);
roomsRouter.patch(
  '/:id/media',
  authenticate,
  validateBody(updateRoomMediaSchema),
  updateRoomMediaHandler,
);
roomsRouter.post(
  '/:id/invite',
  authenticate,
  validateBody(inviteFriendToRoomSchema),
  inviteFriendHandler,
);
roomsRouter.post(
  '/:id/transfer-host',
  authenticate,
  validateBody(transferRoomHostSchema),
  transferHostHandler,
);
roomsRouter.patch(
  '/:id/participants/:targetUserId/mute',
  authenticate,
  validateBody(moderateParticipantSchema),
  muteParticipantHandler,
);
roomsRouter.delete('/:id/participants/:targetUserId', authenticate, removeParticipantHandler);
roomsRouter.get('/:id/stream', authenticate, roomStreamAccessHandler);
roomsRouter.get('/:id/state', authenticate, roomSyncStateHandler);
roomsRouter.post('/:id/start', authenticate, startScheduledRoomHandler);
roomsRouter.post('/:id/remind', authenticate, remindRoomHandler);
