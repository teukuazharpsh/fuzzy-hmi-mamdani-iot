import pino from 'pino';
import { config } from '../config/index.js';

// Logger menulis hanya ke stdout agar tidak mengauskan eMMC STB
export const logger = pino({
  level: config.LOG_LEVEL,
  redact: {
    paths: [
      'password',
      'password_hash',
      'token',
      'jwt',
      'req.headers.authorization',
      'req.headers.cookie',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'fuzzy-hmi-backend',
  },
});
