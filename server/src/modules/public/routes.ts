import { Router } from 'express';
import { config } from '../../config/index.js';
import { handle, ok, parse } from '../../lib/http.js';
import { consume, rl } from '../../lib/rate-limit.js';
import { mongoReady } from '../../db/mongo.js';
import { redisReady } from '../../db/redis.js';
import { busReady } from '../../events/bus.js';
import { Application } from '../../models/application.js';
import { CONSOLE_CLIENT_ID, RESOURCE_SCOPE, WORKSPACE_CLIENT_ID } from '../../oidc/built-in-clients.js';
import { activationSchema, registrationSchema, tokenSchema } from '../registrations/schemas.js';
import { activateAccount, submitRegistration, verifyRegistrationEmail } from '../registrations/service.js';

/** Unauthenticated endpoints: health, runtime config, website registration, activation. */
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
  router.get('/public-config', (_req, res) => {
    const c = config();
    ok(res, {
      issuer: c.ISSUER_URL,
      publicUrl: c.PUBLIC_URL,
      consoleClientId: CONSOLE_CLIENT_ID,
      workspaceClientId: WORKSPACE_CLIENT_ID,
      scope: `openid profile email entitlements ${RESOURCE_SCOPE}`,
      registrationEnabled: true,
    });
  });

  // Applications offered on the registration form (name + clientId only).
  router.get(
    '/catalog',
    handle(async (_req, res) => {
      const apps = await Application.find({ isDeleted: false, status: { $in: ['active', 'draft'] } })
        .select('name clientId description logoUrl')
        .sort({ name: 1 })
        .lean();
      ok(res, apps.map((a) => ({ clientId: a.clientId, name: a.name, description: a.description ?? '', logoUrl: a.logoUrl ?? null })));
    }),
  );

  // FR-REG-01: website sign-up. Always 202 (no account enumeration).
  router.post(
    '/registrations',
    handle(async (req, res) => {
      await consume(rl().registerIp, req.ip ?? 'unknown');
      const input = parse(registrationSchema, req.body);
      await submitRegistration(input, req);
      res.status(202).json({ data: { message: 'Thanks! Please check your inbox to confirm your email address.' } });
    }),
  );

  router.post(
    '/registrations/verify',
    handle(async (req, res) => {
      await consume(rl().publicTokenIp, req.ip ?? 'unknown');
      const { token } = parse(tokenSchema, req.body);
      await verifyRegistrationEmail(token, req);
      ok(res, { message: 'Email confirmed. Our team will review your request.' });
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
