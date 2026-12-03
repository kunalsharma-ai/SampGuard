import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError, handle, ok, parse } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { sendMail } from '../../lib/mailer.js';
import { config } from '../../config/index.js';
import { publish } from '../../events/bus.js';
import { mongoDb } from '../../db/mongo.js';
import { requireAdmin } from '../../middleware/require-token.js';
import { CONSOLE_ROLES, USER_STATUSES, User } from '../../models/user.js';
import { Workspace } from '../../models/workspace.js';
import { Entitlement } from '../../models/entitlement.js';
import { AuditEvent } from '../../models/audit-event.js';
import { revokeAllForAccount } from '../../oidc/adapter.js';
import { createPendingUser, resendActivation } from '../registrations/service.js';

const objectId = z.string().regex(/^[a-f0-9]{24}$/, 'Invalid id');

const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(USER_STATUSES).optional(),
  workspaceId: objectId.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const createSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  name: z.string().trim().min(2).max(120),
  workspaceId: objectId.optional(),
  workspaceRole: z.enum(['owner', 'admin', 'member']).default('member'),
  consoleRole: z.enum(CONSOLE_ROLES).nullable().optional(),
});

const updateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(40),
    consoleRole: z.enum(CONSOLE_ROLES).nullable(),
  })
  .partial();

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function usersRouter(): Router {
  const router = Router();
  const actor = (req: Request) => req.auth!.user;

  router.get(
    '/',
    requireAdmin('read_only'),
    handle(async (req, res) => {
      const q = parse(listSchema, req.query);
      const filter: Record<string, unknown> = {};
      if (q.status) filter.status = q.status;
      if (q.workspaceId) filter['memberships.workspaceId'] = new Types.ObjectId(q.workspaceId);
      if (q.q) {
        const rx = new RegExp(escapeRegex(q.q), 'i');
        filter.$or = [{ email: rx }, { name: rx }];
      }
      const [items, total] = await Promise.all([
        User.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit),
        User.countDocuments(filter),
      ]);
      ok(res, items, { page: q.page, limit: q.limit, total });
    }),
  );

  router.get(
    '/:id',
    requireAdmin('read_only'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const user = await User.findById(id);
      if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      const wsIds = user.memberships.map((m) => m.workspaceId);
      const [workspaces, entitlements, events] = await Promise.all([
        Workspace.find({ _id: { $in: wsIds } }).select('name slug status').lean(),
        Entitlement.find({ workspaceId: { $in: wsIds }, status: 'active', $or: [{ userId: null }, { userId: user._id }] }).lean(),
        AuditEvent.find({ $or: [{ actorId: id }, { targetId: id }] }).sort({ createdAt: -1 }).limit(20).lean(),
      ]);
      ok(res, { user, workspaces, entitlements, events });
    }),
  );

  // FR-REG-10: admin-created accounts use the same activation flow (no emailed passwords).
  router.post(
    '/',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const input = parse(createSchema, req.body);
      if (input.consoleRole && actor(req).consoleRole !== 'super_admin') {
        throw new AppError(403, 'FORBIDDEN', 'Only a super admin can grant console access.');
      }
      if (await User.exists({ email: input.email })) throw new AppError(409, 'EMAIL_IN_USE', 'A user with this email already exists.');
      let workspaceName: string | undefined;
      if (input.workspaceId) {
        const ws = await Workspace.findOne({ _id: input.workspaceId, isDeleted: false });
        if (!ws) throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
        workspaceName = ws.name;
      }
      const { user, token } = await createPendingUser({
        email: input.email,
        name: input.name,
        workspaceId: input.workspaceId ? new Types.ObjectId(input.workspaceId) : undefined,
        workspaceRole: input.workspaceRole,
        consoleRole: input.consoleRole ?? null,
      });
      await sendMail({
        to: user.email,
        subject: 'You have been invited to Sampledge',
        heading: `Hi ${user.name}, you've been invited${workspaceName ? ` to ${workspaceName}` : ''}`,
        lines: ['Set your password to activate your account. This link is valid for 72 hours and can be used once.'],
        action: { label: 'Activate account', url: `${config().PUBLIC_URL}/activate?token=${token}` },
      });
      await audit({ action: 'user.invited', actorId: String(actor(req)._id), targetType: 'user', targetId: String(user._id), req, meta: { consoleRole: input.consoleRole ?? null } });
      await publish('user.created', { userId: String(user._id), workspaceId: input.workspaceId ?? null });
      ok(res, user, undefined, 201);
    }),
  );

  router.patch(
    '/:id',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const input = parse(updateSchema, req.body);
      if ('consoleRole' in input && actor(req).consoleRole !== 'super_admin') {
        throw new AppError(403, 'FORBIDDEN', 'Only a super admin can change console roles.');
      }
      if ('consoleRole' in input && String(actor(req)._id) === id) {
        throw new AppError(400, 'SELF_CHANGE', 'You cannot change your own console role.');
      }
      const user = await User.findByIdAndUpdate(id, { $set: input }, { returnDocument: 'after' });
      if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      await audit({ action: 'user.updated', actorId: String(actor(req)._id), targetType: 'user', targetId: id, req, meta: { fields: Object.keys(input) } });
      await publish('user.updated', { userId: id, changed: Object.keys(input) });
      ok(res, user);
    }),
  );

  // FR-USR-01 / UC-16: disable → revoke every session and token.
  router.post(
    '/:id/disable',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const { reason } = parse(z.object({ reason: z.string().trim().max(500).default('') }), req.body ?? {});
      if (String(actor(req)._id) === id) throw new AppError(400, 'SELF_CHANGE', 'You cannot disable your own account.');
      const user = await User.findByIdAndUpdate(id, { $set: { status: 'disabled', disabledReason: reason } }, { returnDocument: 'after' });
      if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      const revoked = await revokeAllForAccount(mongoDb(), id);
      await audit({ action: 'user.disabled', actorId: String(actor(req)._id), targetType: 'user', targetId: id, req, meta: { reason, revoked } });
      await publish('user.disabled', { userId: id, reason });
      await publish('session.revoked', { userId: id });
      ok(res, user);
    }),
  );

  router.post(
    '/:id/enable',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const current = await User.findById(id).select('+passwordHash');
      if (!current) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      current.status = current.passwordHash ? 'active' : 'pending_activation';
      current.disabledReason = undefined;
      await current.save();
      await audit({ action: 'user.enabled', actorId: String(actor(req)._id), targetType: 'user', targetId: id, req });
      await publish('user.enabled', { userId: id });
      ok(res, current);
    }),
  );

  router.post(
    '/:id/revoke-sessions',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const revoked = await revokeAllForAccount(mongoDb(), id);
      await audit({ action: 'user.sessions_revoked', actorId: String(actor(req)._id), targetType: 'user', targetId: id, req, meta: { revoked } });
      await publish('session.revoked', { userId: id });
      ok(res, { revoked });
    }),
  );

  router.post(
    '/:id/resend-activation',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      await resendActivation(id, req, String(actor(req)._id));
      ok(res, { sent: true });
    }),
  );

  return router;
}
