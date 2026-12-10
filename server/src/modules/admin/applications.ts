import { Router, type Request } from 'express';
import { z } from 'zod';
import { config } from '../../config/index.js';
import { AppError, handle, ok, parse } from '../../lib/http.js';
import { crudFor } from '../../lib/crud.js';
import { audit } from '../../lib/audit.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { publish } from '../../events/bus.js';
import { requireAdmin } from '../../middleware/require-token.js';
import { Application, ACCESS_POLICIES, APP_STATUSES, APP_TYPES, type ApplicationFields } from '../../models/application.js';
import { AppAccess } from '../../models/app-access.js';
import { LoginProvider } from '../../models/login-provider.js';
import { CONSOLE_CLIENT_ID, WORKSPACE_CLIENT_ID } from '../../oidc/built-in-clients.js';

const RESERVED = new Set([CONSOLE_CLIENT_ID, WORKSPACE_CLIENT_ID]);

/** Exact-match redirect URIs; HTTPS required in production except for loopback (native apps). */
const uri = z
  .string()
  .trim()
  .url()
  .max(500)
  .refine((v) => !v.includes('#'), 'Must not contain a fragment (#).')
  .refine((v) => {
    const u = new URL(v);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    return config().NODE_ENV !== 'production' || u.protocol === 'https:' || loopback || !['http:', 'https:'].includes(u.protocol);
  }, 'Use https:// in production.');

const base = {
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional(),
  logoUrl: z.string().trim().url().max(500).optional().or(z.literal('')),
  launchUrl: z.string().trim().url().max(500).optional().or(z.literal('')),
  type: z.enum(APP_TYPES).default('web'),
  redirectUris: z.array(uri).max(20).default([]),
  postLogoutRedirectUris: z.array(uri).max(20).default([]),
  backchannelLogoutUri: uri.optional().or(z.literal('')),
  roles: z.array(z.string().trim().min(1).max(60)).min(1).max(30).default(['User']),
  allowClientCredentials: z.boolean().default(false),
  accessPolicy: z.enum(ACCESS_POLICIES).default('restricted'),
  defaultRole: z.string().trim().max(60).optional().or(z.literal('')),
  enabledProviders: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,39}$/)).max(50).default([]),
};

const createSchema = z.object({
  ...base,
  clientId: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,62}$/, 'Use lowercase letters, numbers and dashes.')
    .optional(),
});

const updateSchema = z
  .object({ ...base, status: z.enum(APP_STATUSES) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update.');

const needsSecret = (type: string) => type === 'web' || type === 'machine';
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

async function assertProviders(keys: string[]): Promise<void> {
  if (!keys.length) return;
  const found = new Set((await LoginProvider.find({ key: { $in: keys } }).select('key').lean()).map((p) => p.key));
  const missing = keys.filter((k) => !found.has(k));
  if (missing.length) throw new AppError(400, 'UNKNOWN_PROVIDER', `Unknown login method: ${missing.join(', ')}`);
}

function assertDefaultRole(role: string | undefined, roles: string[]): void {
  if (role && !roles.includes(role)) throw new AppError(400, 'UNKNOWN_ROLE', 'The default role must be one of the app roles.');
}

export function applicationsRouter(): Router {
  const router = Router();
  const actor = (req: Request) => String(req.auth!.user._id);

  router.get(
    '/',
    requireAdmin('viewer'),
    handle(async (req, res) => {
      const apps = await crudFor<ApplicationFields>(Application, req, actor(req)).list({}, null, { name: 1 });
      const counts = await AppAccess.aggregate<{ _id: { c: string; s: string }; n: number }>([{ $group: { _id: { c: '$clientId', s: '$status' }, n: { $sum: 1 } } }]);
      const count = (c: string, st: string) => counts.find((x) => x._id.c === c && x._id.s === st)?.n ?? 0;
      ok(res, apps.map((a) => ({ ...a, id: String(a._id), _id: undefined, users: count(a.clientId, 'active'), requests: count(a.clientId, 'requested') })));
    }),
  );

  router.get(
    '/:id',
    requireAdmin('viewer'),
    handle(async (req, res) => {
      const app = await crudFor<ApplicationFields>(Application, req, actor(req)).read(String(req.params.id));
      if (!app) throw new AppError(404, 'NOT_FOUND', 'Application not found.');
      ok(res, app);
    }),
  );

  // FR-APP-01/02: "+ Add Application". The secret is returned ONCE and stored only as a hash.
  router.post(
    '/',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const input = parse(createSchema, req.body);
      const clientId = input.clientId ?? slug(input.name);
      if (!clientId || RESERVED.has(clientId)) throw new AppError(400, 'INVALID_CLIENT_ID', 'This client ID is reserved.');
      if (await Application.exists({ clientId })) throw new AppError(409, 'CLIENT_ID_TAKEN', 'An application with this client ID already exists.');

      await assertProviders(input.enabledProviders);
      assertDefaultRole(input.defaultRole, input.roles);
      const secret = needsSecret(input.type) ? randomToken(32) : undefined;
      const app = await crudFor<ApplicationFields>(Application, req, actor(req)).create({
        ...input,
        clientId,
        logoUrl: input.logoUrl || undefined,
        launchUrl: input.launchUrl || undefined,
        backchannelLogoutUri: input.backchannelLogoutUri || undefined,
        status: 'draft',
        secretHash: secret ? sha256(secret) : undefined,
        secretRotatedAt: secret ? new Date() : undefined,
      });
      await audit({ action: 'application.created', actorId: actor(req), targetType: 'application', targetId: String(app._id), clientId, req });
      await publish('application.created', { clientId });
      const plain = await Application.findById(app._id).lean();
      ok(res, { application: plain, clientSecret: secret ?? null }, undefined, 201);
    }),
  );

  router.patch(
    '/:id',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const input = parse(updateSchema, req.body);
      if (input.enabledProviders) await assertProviders(input.enabledProviders);
      if (input.defaultRole || input.roles) {
        const current = await Application.findById(req.params.id).select('roles defaultRole').lean<{ roles?: string[]; defaultRole?: string }>();
        assertDefaultRole(input.defaultRole ?? current?.defaultRole, input.roles ?? current?.roles ?? []);
      }
      const update: Record<string, unknown> = { ...input };
      for (const k of ['logoUrl', 'launchUrl', 'backchannelLogoutUri', 'defaultRole'] as const) if (update[k] === '') update[k] = undefined;
      const app = await crudFor<ApplicationFields>(Application, req, actor(req)).update(String(req.params.id), update);
      await audit({ action: 'application.updated', actorId: actor(req), targetType: 'application', targetId: String(req.params.id), clientId: app?.clientId, req, meta: { fields: Object.keys(input) } });
      await publish('application.updated', { clientId: app?.clientId, fields: Object.keys(input) });
      ok(res, app);
    }),
  );

  router.post(
    '/:id/rotate-secret',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const app = await Application.findOne({ _id: req.params.id, isDeleted: false });
      if (!app) throw new AppError(404, 'NOT_FOUND', 'Application not found.');
      if (!needsSecret(app.type)) throw new AppError(400, 'PUBLIC_CLIENT', 'SPA and native apps use PKCE and have no secret.');
      const secret = randomToken(32);
      app.set({ secretHash: sha256(secret), secretRotatedAt: new Date() });
      await app.save();
      await audit({ action: 'application.secret_rotated', actorId: actor(req), targetType: 'application', targetId: String(app._id), clientId: app.clientId, req });
      ok(res, { clientSecret: secret });
    }),
  );

  router.delete(
    '/:id',
    requireAdmin('super_admin'),
    handle(async (req, res) => {
      const crud = crudFor<ApplicationFields>(Application, req, actor(req));
      const app = await crud.update(String(req.params.id), { status: 'retired' });
      await crud.delete(String(req.params.id));
      await audit({ action: 'application.deleted', actorId: actor(req), targetType: 'application', targetId: String(req.params.id), clientId: app?.clientId, req });
      ok(res, { deleted: true });
    }),
  );

  return router;
}
