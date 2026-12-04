import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError, handle, ok, parse } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { publish } from '../../events/bus.js';
import { mongoDb } from '../../db/mongo.js';
import { requireAdmin } from '../../middleware/require-token.js';
import { IpBlock } from '../../models/ip-block.js';
import { User } from '../../models/user.js';
import { AuditEvent } from '../../models/audit-event.js';
import { revokeAllForAccount } from '../../oidc/adapter.js';
import { isTooBroad, normaliseIp, parseEntry, IpBlockIndex } from '../ip-blocks/matcher.js';
import { invalidateIpBlocks } from '../ip-blocks/service.js';

const objectId = z.string().regex(/^[a-f0-9]{24}$/, 'Invalid id');
const MAX_ENTRIES = 200;
const MAX_USERS = 500;

const createSchema = z
  .object({
    /** One IP or CIDR range per item, e.g. "203.0.113.7", "203.0.113.0/24", "2001:db8::/48". */
    entries: z.array(z.string().trim().min(2).max(64)).min(1).max(MAX_ENTRIES),
    scope: z.enum(['all', 'users']),
    userIds: z.array(objectId).max(MAX_USERS).default([]),
    reason: z.string().trim().max(500).default(''),
    /** Hours until the block lifts; null = permanent. */
    durationHours: z.number().int().min(1).max(24 * 365).nullable().default(null),
    /** Also sign the affected users out everywhere (scope "users" only). */
    revokeSessions: z.boolean().default(false),
    /** Required to block an entry that matches the admin's own current IP. */
    confirmSelfBlock: z.boolean().default(false),
  })
  .refine((v) => v.scope === 'all' || v.userIds.length > 0, { message: 'Choose at least one user.', path: ['userIds'] });

const listSchema = z.object({
  status: z.enum(['active', 'removed', 'expired', 'all']).default('active'),
  userId: objectId.optional(),
});

/** Validates entries; returns normalised unique values or throws a 400 with details. */
function validateEntries(raw: string[]): string[] {
  const invalid: string[] = [];
  const tooBroad: string[] = [];
  const out = new Set<string>();
  for (const r of raw) {
    const e = parseEntry(r);
    if (!e) invalid.push(r);
    else if (isTooBroad(e)) tooBroad.push(r);
    else out.add(e.value);
  }
  if (invalid.length) throw new AppError(400, 'INVALID_IP', `Not a valid IP address or range: ${invalid.slice(0, 5).join(', ')}`, { invalid });
  if (tooBroad.length) {
    throw new AppError(400, 'RANGE_TOO_BROAD', `Range too broad (minimum /8 for IPv4, /32 for IPv6): ${tooBroad.join(', ')}`, { tooBroad });
  }
  return [...out];
}

const ruleStatus = (r: { status: string; expiresAt?: Date | null }) =>
  r.status === 'removed' ? 'removed' : r.expiresAt && r.expiresAt <= new Date() ? 'expired' : 'active';

/** FR-SEC-07/08: block IPs for everyone, for one user, or for many users. */
export function ipBlocksRouter(): Router {
  const router = Router();
  const actor = (req: Request) => req.auth!.user;

  router.get(
    '/',
    requireAdmin('read_only'),
    handle(async (req, res) => {
      const q = parse(listSchema, req.query);
      const now = new Date();
      const filter: Record<string, unknown> = {};
      if (q.status === 'active') Object.assign(filter, { status: 'active', $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] });
      if (q.status === 'removed') filter.status = 'removed';
      if (q.status === 'expired') Object.assign(filter, { status: 'active', expiresAt: { $lte: now } });
      if (q.userId) Object.assign(filter, { $and: [{ $or: [{ scope: 'all' }, { userIds: new Types.ObjectId(q.userId) }] }] });

      const rules = await IpBlock.find(filter).sort({ createdAt: -1 }).limit(500).lean();
      const userIds = [...new Set(rules.flatMap((r) => r.userIds.map(String)))];
      const users = await User.find({ _id: { $in: userIds } }).select('name email').lean();
      const byId = new Map(users.map((u) => [String(u._id), { id: String(u._id), name: u.name, email: u.email }]));
      ok(
        res,
        rules.map((r) => ({
          id: String(r._id),
          entries: r.entries,
          scope: r.scope,
          users: r.userIds.map((id) => byId.get(String(id)) ?? { id: String(id), name: '(deleted user)', email: '' }),
          reason: r.reason,
          status: ruleStatus(r),
          expiresAt: r.expiresAt,
          hits: r.hits,
          lastHitAt: r.lastHitAt,
          createdBy: r.createdBy,
          createdAt: r.createdAt,
        })),
      );
    }),
  );

  /** Recent sign-in IPs of one or more users — helps admins pick what to block. */
  router.get(
    '/recent-ips',
    requireAdmin('read_only'),
    handle(async (req, res) => {
      const ids = parse(z.array(objectId).min(1).max(50), String(req.query.userIds ?? '').split(',').filter(Boolean));
      const rows = await AuditEvent.aggregate<{ _id: string; last: Date; count: number; users: string[] }>([
        { $match: { actorId: { $in: ids }, action: { $in: ['login.success', 'login.failure', 'authorize.denied'] }, ip: { $ne: null } } },
        { $sort: { createdAt: -1 } },
        { $limit: 2000 },
        { $group: { _id: '$ip', last: { $first: '$createdAt' }, count: { $sum: 1 }, users: { $addToSet: '$actorId' } } },
        { $sort: { last: -1 } },
        { $limit: 30 },
      ]);
      ok(res, rows.map((r) => ({ ip: normaliseIp(r._id) ?? r._id, lastSeen: r.last, count: r.count, userIds: r.users })));
    }),
  );

  router.post(
    '/',
    requireAdmin('security_admin'),
    handle(async (req, res) => {
      const input = parse(createSchema, req.body);
      const entries = validateEntries(input.entries);
      const admin = actor(req);

      let userIds: Types.ObjectId[] = [];
      if (input.scope === 'users') {
        const unique = [...new Set(input.userIds)];
        const found = await User.find({ _id: { $in: unique } }).select('_id').lean();
        if (found.length !== unique.length) throw new AppError(400, 'UNKNOWN_USER', 'One or more selected users no longer exist.');
        userIds = found.map((u) => u._id);
      }

      // Lock-out guard: blocking your own current IP needs an explicit confirmation.
      const selfIndex = new IpBlockIndex([{ id: 'new', entries, scope: input.scope, userIds: userIds.map(String) }]);
      if (!input.confirmSelfBlock && selfIndex.matchUser(req.ip, String(admin._id))) {
        throw new AppError(409, 'SELF_BLOCK', `This rule matches your own current IP (${normaliseIp(req.ip)}). Confirm to continue — you may lose access.`, {
          ip: normaliseIp(req.ip),
        });
      }

      const rule = await IpBlock.create({
        entries,
        scope: input.scope,
        userIds,
        reason: input.reason,
        expiresAt: input.durationHours ? new Date(Date.now() + input.durationHours * 3600_000) : null,
        createdBy: String(admin._id),
      });
      invalidateIpBlocks();

      let revoked = 0;
      if (input.revokeSessions && input.scope === 'users') {
        for (const id of userIds) revoked += await revokeAllForAccount(mongoDb(), String(id));
      }

      await audit({
        action: 'ip_block.created',
        actorId: String(admin._id),
        actorEmail: admin.email,
        targetType: 'ip_block',
        targetId: String(rule._id),
        req,
        meta: { entries, scope: input.scope, users: userIds.length, durationHours: input.durationHours, revokedSessions: revoked, reason: input.reason },
      });
      if (revoked) for (const id of userIds) await publish('session.revoked', { userId: String(id), reason: 'ip_block' });
      ok(res, { id: String(rule._id), entries, scope: input.scope, users: userIds.length, revokedSessions: revoked }, undefined, 201);
    }),
  );

  // Lift a block (kept for the audit trail, never hard-deleted).
  router.delete(
    '/:id',
    requireAdmin('security_admin'),
    handle(async (req, res) => {
      const id = parse(objectId, req.params.id);
      const admin = actor(req);
      const rule = await IpBlock.findOneAndUpdate(
        { _id: id, status: 'active' },
        { $set: { status: 'removed', removedBy: String(admin._id), removedAt: new Date() } },
        { returnDocument: 'after' },
      );
      if (!rule) throw new AppError(404, 'NOT_FOUND', 'Active block not found.');
      invalidateIpBlocks();
      await audit({ action: 'ip_block.removed', actorId: String(admin._id), actorEmail: admin.email, targetType: 'ip_block', targetId: id, req, meta: { entries: rule.entries, scope: rule.scope } });
      ok(res, { removed: true });
    }),
  );

  return router;
}
