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
import { registrationsRouter } from './modules/admin/registrations.js';
import { usersRouter } from './modules/admin/users.js';
import { workspacesRouter } from './modules/admin/workspaces.js';
import { overviewRouter } from './modules/admin/overview.js';

/**
 * Express app. Routes (behind the gateway):
 *   /oidc/*                      oidc-provider (discovery, auth, token, jwks, logout, …)
 *   /api/v1/interaction/:uid/*   login/consent interaction (cookie-scoped)
 *   /api/v1/*                    public: health, public-config, catalog, registrations, activation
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

  // oidc-provider must see the raw request: mount BEFORE any body parser.
  app.use('/oidc', provider.callback());

  const api = Router();
  api.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(express.json({ limit: '32kb' }));
  api.use(passport.initialize());

  api.use('/interaction', interactionRouter(provider));
  api.use('/', publicRouter());
  api.use('/me', meRouter());
  api.use('/admin/applications', applicationsRouter());
  api.use('/admin/registrations', registrationsRouter());
  api.use('/admin/users', usersRouter());
  api.use('/admin/workspaces', workspacesRouter());
  api.use('/admin', overviewRouter());
  api.use(notFound);

  app.use('/api/v1', api);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
