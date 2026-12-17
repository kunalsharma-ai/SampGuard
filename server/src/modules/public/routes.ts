import { Router } from 'express';
import { config } from '../../config/index.js';
import { handle, ok, parse } from '../../lib/http.js';
import { consume, rl } from '../../lib/rate-limit.js';
import { mongoReady } from '../../db/mongo.js';
import { redisReady } from '../../db/redis.js';
import { busReady } from '../../events/bus.js';
import { LoginProvider } from '../../models/login-provider.js';
import { CONSOLE_CLIENT_ID, RESOURCE_SCOPE, WORKSPACE_CLIENT_ID } from '../../oidc/built-in-clients.js';
import { activateAccount, activationSchema, signup, signupSchema } from '../accounts/service.js';

/** Unauthenticated endpoints: health, runtime config, email sign-up, activation. */
export function publicRouter(): Router {
  const router = Router();

  router.get(
    '/health',
    handle(async (_req, res) => {
      const checks = { mongo: mongoReady(), redis: await redisReady(), nats: busReady() };
      const healthy = checks.mongo && checks.redis;
      res.status(healthy ? 200 : 503).json({ data: { status: healthy ? 'ok' : 'degraded', checks } });
    }),
  );

  // Runtime settings for the SPAs (no secrets).
  router.get(
    '/public-config',
    handle(async (_req, res) => {
      const c = config();
      const password = await LoginProvider.findOne({ type: 'password' }).select('enabled allowSignup').lean<{ enabled?: boolean; allowSignup?: boolean }>();
      ok(res, {
        issuer: c.ISSUER_URL,
        publicUrl: c.PUBLIC_URL,
        consoleClientId: CONSOLE_CLIENT_ID,
        workspaceClientId: WORKSPACE_CLIENT_ID,
        scope: `openid profile email entitlements ${RESOURCE_SCOPE}`,
        signupEnabled: Boolean(password?.enabled && password?.allowSignup),
      });
    }),
  );

  // Email sign-up. Always 202 (no account enumeration).
  router.post(
    '/signup',
    handle(async (req, res) => {
      await consume(rl().registerIp, req.ip ?? 'unknown');
      const input = parse(signupSchema, req.body);
      const password = await LoginProvider.findOne({ type: 'password' }).select('enabled allowSignup').lean<{ enabled?: boolean; allowSignup?: boolean }>();
      if (password?.enabled && password.allowSignup) await signup(input, req);
      res.status(202).json({ data: { message: 'Thanks! Check your inbox for a link to set your password.' } });
    }),
  );

  router.post(
    '/activation',
    handle(async (req, res) => {
      await consume(rl().publicTokenIp, req.ip ?? 'unknown');
      const { token, password } = parse(activationSchema, req.body);
      await activateAccount(token, password, req);
      ok(res, { message: 'Your account is active. You can sign in now.' });
    }),
  );

  return router;
}
