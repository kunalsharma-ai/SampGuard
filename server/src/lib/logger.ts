import { pino } from 'pino';

/**
 * Structured JSON logger. Secrets are redacted by path; never log tokens,
 * passwords, OTPs, cookies or auth request bodies (AGENTS.md §4).
 */
export const logger = pino({
  level: 'info', // set from config at boot (server.ts)
  base: { service: 'sampguard-server' },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.token',
      '*.client_secret',
      '*.clientSecret',
      '*.refresh_token',
      '*.access_token',
      '*.code',
    ],
    censor: '[redacted]',
  },
});
