import { Router, type Router as ExpressRouter } from 'express';
import { startCallSchema } from '@flickfusion/validation';
import { authenticate } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import {
  acceptCallHandler,
  declineCallHandler,
  endCallHandler,
  getIceConfigHandler,
  listActiveCallsHandler,
  startCallHandler,
} from './calls.controller.js';

export const callsRouter: ExpressRouter = Router();

callsRouter.get('/ice-config', authenticate, getIceConfigHandler);
callsRouter.get('/active', authenticate, listActiveCallsHandler);
callsRouter.post('/start', authenticate, validateBody(startCallSchema), startCallHandler);
callsRouter.post('/:callId/accept', authenticate, acceptCallHandler);
callsRouter.post('/:callId/decline', authenticate, declineCallHandler);
callsRouter.post('/:callId/end', authenticate, endCallHandler);
