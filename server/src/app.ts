import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import passport from 'passport';
import { pinoHttp } from 'pino-http';
import type Provider from 'oidc-provider';
import type { Config } from './config/index.js';
import { logger } from './lib/logger.js';
import { errorHandler, notFound } from './lib/http.js';
import { interactionRouter } from './modules/interaction/routes.js';
import { publicRouter } from './modules/public/routes.js';
import { meRouter } from './modules/me/routes.js';
import { applicationsRouter } from './modules/admin/applications.js';
import { providersRouter } from './modules/admin/providers.js';
import { federationRouter } from './modules/federation/routes.js';
import { usersRouter } from './modules/admin/users.js';
import { overviewRouter } from './modules/admin/overview.js';
import { ipBlocksRouter } from './modules/admin/ip-blocks.js';
import { blockGlobalIps } from './modules/ip-blocks/service.js';

/**
 * Express app. Routes (behind the gateway):
 *   /oidc/*                      oidc-provider (discovery, auth, token, jwks, logout, …)
 *   /api/v1/interaction/:uid/*   login/consent interaction (cookie-scoped)
 *   /api/v1/federation/callback/:key  return URL for Google, Microsoft, … (one per provider)
 *   /api/v1/*                    public: health, public-config, signup, activation
 *   /api/v1/me/*                 Super Workspace API (bearer token)
 *   /api/v1/admin/*              Admin Console API (bearer token + console role)
 */
export function createApp(cfg: Config, provider: Provider): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', cfg.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req.headers['x-request-id'] as string | undefined) ?? crypto.randomUUID(),
      autoLogging: { ignore: (req) => req.url === '/api/v1/health' },
      serializers: {
        req: (req: { method: string; url: string; id: string }) => ({ id: req.id, method: req.method, url: req.url.split('?')[0] }),
      },
    }),
  );

  // Global IP blocks (FR-SEC-07) on browser-facing OIDC routes. Server-to-server
  // endpoints (/token, /jwks, introspection, revocation) are called by app
  // servers, not users, so they are not covered here.
  app.use('/oidc', (req, res, next) => {
    if (req.path.startsWith('/auth') || req.path.startsWith('/session/end')) return void blockGlobalIps(req, res, next);
    next();
  });

  // oidc-provider must see the raw request: mount BEFORE any body parser.
  app.use('/oidc', provider.callback());

  const api = Router();
  api.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use((req, res, next) => (req.path === '/health' ? next() : void blockGlobalIps(req, res, next)));
  api.use(express.json({ limit: '32kb' }));
  api.use(passport.initialize());

  api.use('/interaction', interactionRouter(provider));
  api.use('/federation', federationRouter());
  api.use('/', publicRouter());
  api.use('/me', meRouter());
  api.use('/admin/applications', applicationsRouter());
  api.use('/admin/providers', providersRouter());
  api.use('/admin/users', usersRouter());
  api.use('/admin/ip-blocks', ipBlocksRouter());
  api.use('/admin', overviewRouter());
  api.use(notFound);

  app.use('/api/v1', api);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
