import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError, handle, ok, parse } from '../../lib/http.js';
import { crudFor } from '../../lib/crud.js';
import { audit } from '../../lib/audit.js';
import { publish } from '../../events/bus.js';
import { requireAdmin } from '../../middleware/require-token.js';
import { Workspace, type WorkspaceFields } from '../../models/workspace.js';
import { User } from '../../models/user.js';
import { Entitlement } from '../../models/entitlement.js';
import { Application } from '../../models/application.js';

const objectId = z.string().regex(/^[a-f0-9]{24}$/, 'Invalid id');
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'workspace';

const createSchema = z.object({
  name: z.string().trim().min(2).max(160),
  country: z.string().trim().max(80).optional(),
  industry: z.string().trim().max(120).optional(),
  plan: z.string().trim().max(40).default('standard'),
});
const updateSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
    country: z.string().trim().max(80),
    plan: z.string().trim().max(40),
    status: z.enum(['active', 'suspended']),
  })
  .partial();
const memberSchema = z.object({ userId: objectId, role: z.enum(['owner', 'admin', 'member']).default('member') });
const entitlementSchema = z.object({
  clientId: z.string().trim().min(2).max(80),
  userId: objectId.nullable().optional(),
  roles: z.array(z.string().trim().min(1).max(60)).min(1).max(20),
  seats: z.number().int().min(0).max(100000).nullable().optional(),
});

export function workspacesRouter(): Router {
  const router = Router();
  const actor = (req: Request) => String(req.auth!.user._id);

  router.get(
    '/',
    requireAdmin('read_only'),
    handle(async (req, res) => {
      const items = await crudFor<WorkspaceFields>(Workspace, req, actor(req)).list({}, null, { name: 1 });
      const ids = items.map((w) => w._id);
      const [members, ents] = await Promise.all([
        User.aggregate<{ _id: Types.ObjectId; n: number }>([
          { $unwind: '$memberships' },
          { $match: { 'memberships.workspaceId': { $in: ids } } },
          { $group: { _id: '$memberships.workspaceId', n: { $sum: 1 } } },
        ]),
        Entitlement.aggregate<{ _id: Types.ObjectId; apps: string[] }>([
          { $match: { workspaceId: { $in: ids }, status: 'active' } },
          { $group: { _id: '$workspaceId', apps: { $addToSet: '$clientId' } } },
        ]),
      ]);
      const m = new Map(members.map((x) => [String(x._id), x.n]));
      const e = new Map(ents.map((x) => [String(x._id), x.apps]));
      ok(res, items.map((w) => ({ ...w, id: String(w._id), _id: undefined, members: m.get(String(w._id)) ?? 0, apps: e.get(String(w._id)) ?? [] })));
    }),
  );

  router.post(
    '/',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const input = parse(createSchema, req.body);
      let slug = slugify(input.name);
      for (let i = 2; await Workspace.exists({ slug }); i++) slug = `${slugify(input.name)}-${i}`;
      const ws = await crudFor<WorkspaceFields>(Workspace, req, actor(req)).create({ ...input, slug, status: 'active' });
      await audit({ action: 'workspace.created', actorId: actor(req), targetType: 'workspace', targetId: String(ws._id), req });
      ok(res, ws, undefined, 201);
    }),
  );

  router.get(
    '/:id',
    requireAdmin('read_only'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const ws = await crudFor<WorkspaceFields>(Workspace, req, actor(req)).read(id);
      if (!ws) throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
      const [members, entitlements] = await Promise.all([
        User.find({ 'memberships.workspaceId': new Types.ObjectId(id) }).select('email name status memberships lastLoginAt'),
        Entitlement.find({ workspaceId: id }).sort({ status: 1, clientId: 1 }).lean(),
      ]);
      ok(res, {
        workspace: ws,
        members: members.map((u) => ({
          id: String(u._id),
          email: u.email,
          name: u.name,
          status: u.status,
          lastLoginAt: u.lastLoginAt,
          role: u.memberships.find((mm) => String(mm.workspaceId) === id)?.role ?? 'member',
        })),
        entitlements: entitlements.map((en) => ({ ...en, id: String(en._id), _id: undefined })),
      });
    }),
  );

  router.patch(
    '/:id',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const input = parse(updateSchema, req.body);
      const ws = await crudFor<WorkspaceFields>(Workspace, req, actor(req)).update(id, input);
      await audit({ action: 'workspace.updated', actorId: actor(req), targetType: 'workspace', targetId: id, req, meta: { fields: Object.keys(input) } });
      ok(res, ws);
    }),
  );

  router.post(
    '/:id/members',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const input = parse(memberSchema, req.body);
      if (!(await Workspace.exists({ _id: id, isDeleted: false }))) throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
      const user = await User.findById(input.userId);
      if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found.');
      const existing = user.memberships.find((mm) => String(mm.workspaceId) === id);
      if (existing) existing.role = input.role;
      else user.memberships.push({ workspaceId: new Types.ObjectId(id), role: input.role });
      await user.save();
      await audit({ action: 'workspace.member_set', actorId: actor(req), targetType: 'workspace', targetId: id, req, meta: { userId: input.userId, role: input.role } });
      ok(res, { userId: input.userId, role: input.role });
    }),
  );

  router.delete(
    '/:id/members/:userId',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const userId = parse(objectId, req.params.userId);
      await User.updateOne({ _id: userId }, { $pull: { memberships: { workspaceId: new Types.ObjectId(id) } } });
      await audit({ action: 'workspace.member_removed', actorId: actor(req), targetType: 'workspace', targetId: id, req, meta: { userId } });
      ok(res, { removed: true });
    }),
  );

  // FR-ENT-01: grant app access to a whole workspace or one member.
  router.post(
    '/:id/entitlements',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const input = parse(entitlementSchema, req.body);
      if (!(await Workspace.exists({ _id: id, isDeleted: false }))) throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
      const app = await Application.findOne({ clientId: input.clientId, isDeleted: false }).lean();
      if (!app) throw new AppError(404, 'NOT_FOUND', 'Application not found.');
      const invalidRoles = input.roles.filter((r) => !app.roles.includes(r));
      if (invalidRoles.length) throw new AppError(400, 'INVALID_ROLE', `Unknown role(s) for ${app.name}: ${invalidRoles.join(', ')}`);
      const ent = await Entitlement.create({
        workspaceId: id,
        clientId: input.clientId,
        userId: input.userId ?? null,
        roles: input.roles,
        seats: input.seats ?? null,
        source: 'manual',
        createdBy: actor(req),
      });
      await audit({ action: 'entitlement.granted', actorId: actor(req), targetType: 'workspace', targetId: id, clientId: input.clientId, req, meta: { roles: input.roles, userId: input.userId ?? null } });
      await publish('entitlement.granted', { workspaceId: id, clientId: input.clientId, userId: input.userId ?? null, roles: input.roles });
      ok(res, ent, undefined, 201);
    }),
  );

  router.delete(
    '/:id/entitlements/:entitlementId',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const entId = parse(objectId, req.params.entitlementId);
      const ent = await Entitlement.findOneAndUpdate({ _id: entId, workspaceId: id }, { $set: { status: 'revoked' } }, { returnDocument: 'after' });
      if (!ent) throw new AppError(404, 'NOT_FOUND', 'Entitlement not found.');
      await audit({ action: 'entitlement.revoked', actorId: actor(req), targetType: 'workspace', targetId: id, clientId: ent.clientId, req });
      await publish('entitlement.revoked', { workspaceId: id, clientId: ent.clientId, userId: ent.userId ? String(ent.userId) : null });
      ok(res, ent);
    }),
  );

  return router;
}
