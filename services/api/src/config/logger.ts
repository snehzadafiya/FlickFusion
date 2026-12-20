import pino from 'pino';
import { env } from './env.js';

export const logger = pino({
  level: env.isTest ? 'silent' : env.isProduction ? 'info' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      "req.headers['x-host-secret']",
      '*.password',
      '*.newPassword',
      '*.passwordHash',
      '*.refreshToken',
      '*.accessToken',
      '*.idToken',
      '*.token',
      '*.streamToken',
      '*.hostSecret',
      '*.secret',
    ],
    censor: '[REDACTED]',
  },
});
