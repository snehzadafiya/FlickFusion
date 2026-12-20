import { Router, type Router as ExpressRouter } from 'express';
import {
  forgotPasswordSchema,
  googleAuthSchema,
  loginSchema,
  refreshTokenSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@flickfusion/validation';
import {
  authenticate,
  optionalAuthenticate,
  requireSameOriginForCookies,
} from '../../middleware/auth.js';
import { authRateLimiter } from '../../middleware/rateLimit.js';
import { validateBody } from '../../middleware/validate.js';
import {
  forgotPasswordHandler,
  googleAuthHandler,
  loginHandler,
  logoutAllHandler,
  logoutHandler,
  meHandler,
  refreshHandler,
  registerHandler,
  resendVerificationHandler,
  resetPasswordHandler,
  verifyEmailHandler,
} from './auth.controller.js';

export const authRouter: ExpressRouter = Router();

authRouter.post('/register', authRateLimiter, validateBody(registerSchema), registerHandler);
authRouter.post('/login', authRateLimiter, validateBody(loginSchema), loginHandler);
authRouter.post('/google', authRateLimiter, validateBody(googleAuthSchema), googleAuthHandler);
authRouter.post('/verify-email', validateBody(verifyEmailSchema), verifyEmailHandler);
authRouter.post(
  '/resend-verification',
  authRateLimiter,
  validateBody(resendVerificationSchema),
  resendVerificationHandler,
);
authRouter.post(
  '/forgot-password',
  authRateLimiter,
  validateBody(forgotPasswordSchema),
  forgotPasswordHandler,
);
authRouter.post(
  '/reset-password',
  authRateLimiter,
  validateBody(resetPasswordSchema),
  resetPasswordHandler,
);
authRouter.post(
  '/refresh',
  requireSameOriginForCookies,
  validateBody(refreshTokenSchema),
  refreshHandler,
);
authRouter.post('/logout', requireSameOriginForCookies, optionalAuthenticate, logoutHandler);
authRouter.post('/logout-all', authenticate, logoutAllHandler);
authRouter.get('/me', authenticate, meHandler);
