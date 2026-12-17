import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError, handle, ok, parse } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { sendMail } from '../../lib/mailer.js';
import { publish } from '../../events/bus.js';
import { mongoDb } from '../../db/mongo.js';
import { requireAdmin } from '../../middleware/require-token.js';
import { CONSOLE_ROLES, USER_STATUSES, User } from '../../models/user.js';
import { AppAccess, ACCESS_STATUSES } from '../../models/app-access.js';
import { Application } from '../../models/application.js';
import { AuditEvent } from '../../models/audit-event.js';
import { revokeAllForAccount } from '../../oidc/adapter.js';
import { activationUrl, createPendingUser, resendActivation } from '../accounts/service.js';

const objectId = z.string().regex(/^[a-f0-9]{24}$/, 'Invalid id');
const clientIdSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,62}$/);

const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(USER_STATUSES).optional(),
  admins: z.enum(['1', 'true']).optional(), // only internal admins
  clientId: clientIdSchema.optional(),
  accessStatus: z.enum(ACCESS_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const createSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  name: z.string().trim().min(2).max(120),
  apps: z.array(z.object({ clientId: clientIdSchema, roles: z.array(z.string().trim().min(1).max(60)).max(20).default([]) })).max(50).default([]),
  consoleRole: z.enum(CONSOLE_ROLES).nullable().optional(),
});

const updateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(40),
    consoleRole: z.enum(CONSOLE_ROLES).nullable(),
  })
  .partial();

const accessSchema = z.object({
  roles: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  status: z.enum(['active', 'revoked']).default('active'),
  validUntil: z.coerce.date().nullable().optional(),
});

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Users = identities only. App access is per user × app; business data lives in the apps. */
export function usersRouter(): Router {
  const router = Router();
  const actor = (req: Request) => req.auth!.user;
  const actorId = (req: Request) => String(actor(req)._id);

  router.get(
    '/',
    requireAdmin('viewer'),
    handle(async (req, res) => {
      const q = parse(listSchema, req.query);
      const filter: Record<string, unknown> = {};
      if (q.status) filter.status = q.status;
      if (q.admins) filter.consoleRole = { $ne: null };
      if (q.clientId) {
        const ids = await AppAccess.find({ clientId: q.clientId, ...(q.accessStatus ? { status: q.accessStatus } : {}) }).distinct('userId');
        filter._id = { $in: ids };
      } else if (q.accessStatus) {
        filter._id = { $in: await AppAccess.find({ status: q.accessStatus }).distinct('userId') };
      }
      if (q.q) {
        const rx = new RegExp(escapeRegex(q.q), 'i');
        filter.$or = [{ email: rx }, { name: rx }];
      }
      const [items, total] = await Promise.all([
        User.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit),
        User.countDocuments(filter),
      ]);
      const access = await AppAccess.find({ userId: { $in: items.map((u) => u._id) } }).select('userId clientId status').lean();
      const byUser = new Map<string, { clientId: string; status: string }[]>();
      for (const a of access) {
        const k = String(a.userId);
        byUser.set(k, [...(byUser.get(k) ?? []), { clientId: a.clientId, status: a.status }]);
      }
      ok(
        res,
        items.map((u) => ({ ...u.toJSON(), apps: byUser.get(String(u._id)) ?? [], providers: [...new Set(u.identities.map((i) => i.provider))] })),
        { page: q.page, limit: q.limit, total },
      );
    }),
  );

  router.get(
    '/:id',
    requireAdmin('viewer'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const user = await User.findById(id).select('+passwordHash');
      if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      const [access, events] = await Promise.all([
        AppAccess.find({ userId: user._id }).sort({ clientId: 1 }),
        AuditEvent.find({ $or: [{ actorId: id }, { targetId: id }] }).sort({ createdAt: -1 }).limit(30).lean(),
      ]);
      const hasPassword = Boolean(user.passwordHash);
      user.passwordHash = undefined;
      ok(res, { user: { ...user.toJSON(), hasPassword }, access, events });
    }),
  );

  // Invite: same activation flow as sign-up (no emailed passwords).
  router.post(
    '/',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const input = parse(createSchema, req.body);
      if (input.consoleRole && actor(req).consoleRole !== 'super_admin') throw new AppError(403, 'FORBIDDEN', 'Only a super admin can add administrators.');
      if (await User.exists({ email: input.email })) throw new AppError(409, 'EMAIL_IN_USE', 'A user with this email already exists.');
      const known = new Set((await Application.find({ clientId: { $in: input.apps.map((a) => a.clientId) }, isDeleted: false }).select('clientId').lean()).map((a) => a.clientId));
      const unknown = input.apps.filter((a) => !known.has(a.clientId)).map((a) => a.clientId);
      if (unknown.length) throw new AppError(400, 'UNKNOWN_APP', `Unknown app: ${unknown.join(', ')}`);

      const { user, token } = await createPendingUser({ email: input.email, name: input.name, consoleRole: input.consoleRole ?? null });
      if (input.apps.length) {
        await AppAccess.insertMany(input.apps.map((a) => ({ userId: user._id, clientId: a.clientId, roles: a.roles, status: 'active', source: 'invite', updatedBy: actorId(req) })));
      }
      await sendMail({
        to: user.email,
        subject: 'You have been invited to Sampledge',
        heading: `Hi ${user.name}, you've been invited`,
        lines: ['Set your password to activate your account. This link is valid for 72 hours and can be used once. You can also sign in with Google or Microsoft using this email address.'],
        action: { label: 'Activate account', url: activationUrl(token) },
      });
      await audit({ action: 'user.invited', actorId: actorId(req), targetType: 'user', targetId: String(user._id), req, meta: { apps: input.apps.map((a) => a.clientId), consoleRole: input.consoleRole ?? null } });
      await publish('user.created', { userId: String(user._id), source: 'invite' });
      ok(res, user, undefined, 201);
    }),
  );

  router.patch(
    '/:id',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const input = parse(updateSchema, req.body);
      if ('consoleRole' in input) {
        if (actor(req).consoleRole !== 'super_admin') throw new AppError(403, 'FORBIDDEN', 'Only a super admin can change admin roles.');
        if (actorId(req) === id) throw new AppError(400, 'SELF_CHANGE', 'You cannot change your own admin role.');
        if (input.consoleRole !== 'super_admin') {
          const target = await User.findById(id).select('consoleRole').lean();
          if (target?.consoleRole === 'super_admin' && (await User.countDocuments({ consoleRole: 'super_admin', status: 'active' })) < 2) {
            throw new AppError(400, 'LAST_SUPER_ADMIN', 'There must always be at least one super admin.');
          }
        }
      }
      const user = await User.findByIdAndUpdate(id, { $set: input }, { returnDocument: 'after' });
      if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      await audit({ action: 'consoleRole' in input ? 'admin.role_changed' : 'user.updated', actorId: actorId(req), targetType: 'user', targetId: id, req, meta: { fields: Object.keys(input), consoleRole: input.consoleRole } });
      await publish('user.updated', { userId: id, changed: Object.keys(input) });
      ok(res, user);
    }),
  );

  // Give, change or revoke access to one app.
  router.put(
    '/:id/access/:clientId',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const clientId = parse(clientIdSchema, req.params.clientId);
      const input = parse(accessSchema, req.body ?? {});
      const [user, app] = await Promise.all([User.exists({ _id: id }), Application.findOne({ clientId, isDeleted: false }).select('roles').lean<{ roles?: string[] }>()]);
      if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      if (!app) throw new AppError(404, 'NOT_FOUND', 'App not found.');
      const bad = input.roles.filter((r) => !(app.roles ?? []).includes(r));
      if (bad.length) throw new AppError(400, 'UNKNOWN_ROLE', `Not a role of this app: ${bad.join(', ')}`);
      const doc = await AppAccess.findOneAndUpdate(
        { userId: new Types.ObjectId(id), clientId },
        { $set: { status: input.status, roles: input.roles, validUntil: input.validUntil ?? null, updatedBy: actorId(req) }, $setOnInsert: { source: 'admin' } },
        { upsert: true, returnDocument: 'after' },
      );
      if (input.status === 'revoked') await revokeAllForAccount(mongoDb(), id); // tokens for the app stop on next refresh; sessions end now
      await audit({ action: input.status === 'revoked' ? 'access.revoked' : 'access.granted', actorId: actorId(req), targetType: 'user', targetId: id, clientId, req, meta: { roles: input.roles } });
      await publish(input.status === 'revoked' ? 'access.revoked' : 'access.granted', { userId: id, clientId, status: input.status, roles: input.roles });
      ok(res, doc);
    }),
  );

  router.delete(
    '/:id/access/:clientId',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const clientId = parse(clientIdSchema, req.params.clientId);
      await AppAccess.deleteOne({ userId: new Types.ObjectId(id), clientId });
      await revokeAllForAccount(mongoDb(), id);
      await audit({ action: 'access.removed', actorId: actorId(req), targetType: 'user', targetId: id, clientId, req });
      await publish('access.removed', { userId: id, clientId });
      ok(res, { removed: true });
    }),
  );

  // Unlink a social / company login (the user keeps the account).
  router.delete(
    '/:id/identities/:provider/:subject',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const provider = String(req.params.provider).slice(0, 40);
      const subject = String(req.params.subject).slice(0, 300);
      const user = await User.findById(id).select('+passwordHash');
      if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      const remaining = user.identities.filter((i) => !(i.provider === provider && i.subject === subject));
      if (remaining.length === user.identities.length) throw new AppError(404, 'NOT_FOUND', 'Login not found.');
      if (!remaining.length && !user.passwordHash) throw new AppError(400, 'LAST_LOGIN', 'This is the user’s only way to sign in. Send them an activation link first.');
      user.set('identities', remaining);
      await user.save();
      await audit({ action: 'identity.unlinked', actorId: actorId(req), targetType: 'user', targetId: id, req, meta: { provider } });
      ok(res, { unlinked: true });
    }),
  );

  router.post(
    '/:id/disable',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const { reason } = parse(z.object({ reason: z.string().trim().max(500).default('') }), req.body ?? {});
      if (actorId(req) === id) throw new AppError(400, 'SELF_CHANGE', 'You cannot disable your own account.');
      const user = await User.findByIdAndUpdate(id, { $set: { status: 'disabled', disabledReason: reason } }, { returnDocument: 'after' });
      if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      const revoked = await revokeAllForAccount(mongoDb(), id);
      await audit({ action: 'user.disabled', actorId: actorId(req), targetType: 'user', targetId: id, req, meta: { reason, revoked } });
      await publish('user.disabled', { userId: id, reason });
      await publish('session.revoked', { userId: id });
      ok(res, user);
    }),
  );

  router.post(
    '/:id/enable',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const current = await User.findById(id).select('+passwordHash');
      if (!current) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      current.status = current.passwordHash || current.identities.length ? 'active' : 'pending_activation';
      current.disabledReason = undefined;
      await current.save();
      await audit({ action: 'user.enabled', actorId: actorId(req), targetType: 'user', targetId: id, req });
      await publish('user.enabled', { userId: id });
      ok(res, current);
    }),
  );

  router.post(
    '/:id/revoke-sessions',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const revoked = await revokeAllForAccount(mongoDb(), id);
      await audit({ action: 'user.sessions_revoked', actorId: actorId(req), targetType: 'user', targetId: id, req, meta: { revoked } });
      await publish('session.revoked', { userId: id });
      ok(res, { revoked });
    }),
  );

  router.post(
    '/:id/resend-activation',
    requireAdmin('admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      await resendActivation(id, req, actorId(req));
      ok(res, { sent: true });
    }),
  );

  return router;
}
