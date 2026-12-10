import { Router, type Request } from 'express';
import { z } from 'zod';
import { AppError, handle, ok, parse } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { sealSecret } from '../../lib/secrets.js';
import { requireAdmin } from '../../middleware/require-token.js';
import { LoginProvider, PROVIDER_TYPES, type ProviderType } from '../../models/login-provider.js';
import { Application } from '../../models/application.js';
import { CATALOG, ZOHO_DCS } from '../federation/catalog.js';
import { endpointsFor, FederationError } from '../federation/client.js';
import { callbackUrl } from '../federation/service.js';

const key = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,39}$/, 'Use 2–40 lowercase letters, numbers and dashes.');

const settings = z
  .object({
    tenant: z.string().trim().max(100).regex(/^[A-Za-z0-9.-]*$/, 'Invalid tenant').optional(),
    teamId: z.string().trim().max(20).regex(/^[A-Z0-9]*$/, 'Use the 10-character Team ID').optional(),
    keyId: z.string().trim().max(20).regex(/^[A-Z0-9]*$/, 'Use the 10-character Key ID').optional(),
    dataCenter: z.enum(ZOHO_DCS).optional(),
    issuer: z.string().trim().url().max(300).refine((v) => v.startsWith('https://'), 'Use https://').optional().or(z.literal('')),
    scopes: z.string().trim().max(300).optional(),
    trustEmail: z.boolean().optional(),
  })
  .partial();

const base = {
  displayName: z.string().trim().min(2).max(60),
  enabled: z.boolean(),
  order: z.number().int().min(0).max(10_000),
  allowSignup: z.boolean(),
  clientId: z.string().trim().max(300),
  /** Write-only. Empty / missing = keep the current secret. */
  secret: z.string().max(10_000),
  settings,
};

const createSchema = z.object({ ...base, type: z.enum(PROVIDER_TYPES), key: key.optional() }).partial({ enabled: true, order: true, allowSignup: true, clientId: true, secret: true, settings: true });
const updateSchema = z.object(base).partial();
const reorderSchema = z.object({ keys: z.array(key).min(1).max(100) });

/** Missing settings that stop a provider from working (shown in the console). */
function missingFor(type: ProviderType, p: { clientId?: string | null; hasSecret?: boolean; settings?: Record<string, unknown> | null }): string[] {
  const s = p.settings ?? {};
  return CATALOG[type].needs.filter((n) => (n === 'clientId' ? !p.clientId : n === 'secret' ? !p.hasSecret : !s[n]));
}

const view = (doc: { toJSON(): Record<string, unknown> }) => {
  const j = doc.toJSON() as Record<string, unknown> & { type: ProviderType; key: string };
  return { ...j, label: CATALOG[j.type].label, callbackUrl: j.type === 'password' ? null : callbackUrl(j.key), missing: missingFor(j.type, j as never) };
};

/** Admin API for login methods. Secrets are write-only and stored encrypted. */
export function providersRouter(): Router {
  const router = Router();
  const actorId = (req: Request) => String(req.auth!.user._id);

  // Types the console can add, with what each needs and where to get it.
  router.get('/catalog', requireAdmin('viewer'), (_req, res) => {
    ok(
      res,
      PROVIDER_TYPES.map((t) => ({ type: t, label: CATALOG[t].label, needs: CATALOG[t].needs, docs: CATALOG[t].docs, scopes: CATALOG[t].scopes })),
    );
  });

  router.get(
    '/',
    requireAdmin('viewer'),
    handle(async (_req, res) => {
      const list = await LoginProvider.find().sort({ order: 1, displayName: 1 });
      const apps = await Application.find({ isDeleted: false }).select('clientId name enabledProviders').lean<{ clientId: string; name: string; enabledProviders?: string[] }[]>();
      ok(
        res,
        list.map((p) => ({
          ...view(p),
          // Apps that show this provider (apps with an empty list show every enabled provider).
          apps: apps.filter((a) => !a.enabledProviders?.length || a.enabledProviders.includes(p.key)).map((a) => ({ clientId: a.clientId, name: a.name })),
        })),
      );
    }),
  );

  router.post(
    '/',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const input = parse(createSchema, req.body);
      if (input.type === 'password' && (await LoginProvider.exists({ type: 'password' }))) throw new AppError(409, 'EXISTS', 'Email & password already exists.');
      const k = input.key ?? input.type;
      if (await LoginProvider.exists({ key: k })) throw new AppError(409, 'KEY_IN_USE', `A provider with key "${k}" already exists — choose another key.`);
      const last = await LoginProvider.findOne().sort({ order: -1 }).select('order').lean<{ order?: number }>();
      const doc = await LoginProvider.create({
        key: k,
        type: input.type,
        displayName: input.displayName ?? CATALOG[input.type].label,
        enabled: false, // turned on after it is configured and tested
        order: input.order ?? (last?.order ?? 0) + 10,
        allowSignup: input.allowSignup ?? true,
        clientId: input.clientId ?? '',
        settings: input.settings ?? {},
        ...(input.secret ? { secretEnc: sealSecret(input.secret), secretUpdatedAt: new Date() } : {}),
        createdBy: actorId(req),
      });
      await audit({ action: 'provider.created', actorId: actorId(req), targetType: 'provider', targetId: k, req, meta: { type: input.type } });
      ok(res, view(doc), undefined, 201);
    }),
  );

  router.patch(
    '/:key',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const k = parse(key, req.params.key);
      const input = parse(updateSchema, req.body);
      const doc = await LoginProvider.findOne({ key: k });
      if (!doc) throw new AppError(404, 'NOT_FOUND', 'Provider not found.');
      const { secret, settings: s, ...rest } = input;
      doc.set(rest);
      if (s) doc.set('settings', { ...(doc.toObject().settings ?? {}), ...s });
      if (secret) {
        doc.set('secretEnc', sealSecret(secret));
        doc.secretUpdatedAt = new Date();
      }
      if (doc.enabled) {
        const missing = missingFor(doc.type as ProviderType, { clientId: doc.clientId, hasSecret: Boolean(doc.secretUpdatedAt), settings: doc.toObject().settings as Record<string, unknown> });
        if (missing.length) throw new AppError(400, 'INCOMPLETE', `Fill in ${missing.join(', ')} before turning this provider on.`, { missing });
      }
      if (doc.type === 'password' && input.enabled === false) {
        const others = await LoginProvider.countDocuments({ enabled: true, key: { $ne: k } });
        if (!others) throw new AppError(400, 'LAST_METHOD', 'At least one sign-in method must stay on.');
      }
      doc.updatedBy = actorId(req);
      await doc.save();
      await audit({
        action: 'provider.updated',
        actorId: actorId(req),
        targetType: 'provider',
        targetId: k,
        req,
        meta: { fields: Object.keys(input).filter((f) => f !== 'secret'), secretReplaced: Boolean(secret) },
      });
      ok(res, view(doc));
    }),
  );

  router.post(
    '/reorder',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const { keys } = parse(reorderSchema, req.body);
      await Promise.all(keys.map((k, i) => LoginProvider.updateOne({ key: k }, { $set: { order: (i + 1) * 10 } })));
      await audit({ action: 'provider.reordered', actorId: actorId(req), targetType: 'provider', req, meta: { keys } });
      ok(res, { reordered: keys.length });
    }),
  );

  // Checks what can be checked without a real user: endpoints reachable / discovery valid.
  router.post(
    '/:key/test',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const k = parse(key, req.params.key);
      const doc = await LoginProvider.findOne({ key: k });
      if (!doc) throw new AppError(404, 'NOT_FOUND', 'Provider not found.');
      const missing = missingFor(doc.type as ProviderType, { clientId: doc.clientId, hasSecret: Boolean(doc.secretUpdatedAt), settings: doc.toObject().settings as Record<string, unknown> });
      if (doc.type === 'password') return ok(res, { ok: true, checks: [{ name: 'Built in', ok: true }] });
      const checks: { name: string; ok: boolean; detail?: string }[] = [{ name: 'Settings complete', ok: !missing.length, detail: missing.length ? `Missing: ${missing.join(', ')}` : undefined }];
      try {
        const ep = await endpointsFor({ key: doc.key, type: doc.type as ProviderType, clientId: doc.clientId, settings: doc.toObject().settings ?? {} });
        checks.push({ name: 'Endpoints', ok: true, detail: new URL(ep.authorize).host });
        if (ep.jwks) {
          const r = await fetch(ep.jwks, { signal: AbortSignal.timeout(8000) }).catch(() => null);
          checks.push({ name: 'Signing keys reachable', ok: Boolean(r?.ok), detail: r ? `HTTP ${r.status}` : 'not reachable' });
        }
      } catch (err) {
        checks.push({ name: 'Endpoints', ok: false, detail: err instanceof FederationError ? err.message : 'Could not load endpoints' });
      }
      checks.push({ name: 'Real sign-in', ok: true, detail: `Try it from an app's sign-in page. Register this callback URL with the provider: ${callbackUrl(doc.key)}` });
      ok(res, { ok: checks.every((c) => c.ok), checks });
    }),
  );

  router.delete(
    '/:key',
    requireAdmin('super_admin'),
    handle(async (req, res) => {
      const k = parse(key, req.params.key);
      const doc = await LoginProvider.findOne({ key: k });
      if (!doc) throw new AppError(404, 'NOT_FOUND', 'Provider not found.');
      if (doc.type === 'password') throw new AppError(400, 'BUILT_IN', 'Email & password cannot be deleted — turn it off instead.');
      await doc.deleteOne();
      await Application.updateMany({ enabledProviders: k }, { $pull: { enabledProviders: k } });
      // Linked identities stay on users (history); they simply cannot be used to sign in any more.
      await audit({ action: 'provider.deleted', actorId: actorId(req), targetType: 'provider', targetId: k, req });
      ok(res, { deleted: true });
    }),
  );

  return router;
}
