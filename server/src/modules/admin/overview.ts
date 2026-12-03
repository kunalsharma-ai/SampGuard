import { Router } from 'express';
import { z } from 'zod';
import { handle, ok, parse } from '../../lib/http.js';
import { requireAdmin } from '../../middleware/require-token.js';
import { User } from '../../models/user.js';
import { Workspace } from '../../models/workspace.js';
import { Application } from '../../models/application.js';
import { Registration } from '../../models/registration.js';
import { AuditEvent } from '../../models/audit-event.js';
import { mongoDb } from '../../db/mongo.js';

/** FR-CON-01 overview dashboard + FR-CON-09 audit log viewer. */
export function overviewRouter(): Router {
  const router = Router();

  router.get(
    '/overview',
    requireAdmin('read_only'),
    handle(async (_req, res) => {
      const since = new Date(Date.now() - 7 * 24 * 3600 * 1000);
      since.setUTCHours(0, 0, 0, 0);
      const [users, active, pendingActivation, disabled, workspaces, apps, pendingRegs, loginsByDay, loginsByApp, failed, sessions] =
        await Promise.all([
          User.countDocuments({}),
          User.countDocuments({ status: 'active' }),
          User.countDocuments({ status: 'pending_activation' }),
          User.countDocuments({ status: 'disabled' }),
          Workspace.countDocuments({ isDeleted: false }),
          Application.countDocuments({ isDeleted: false, status: { $ne: 'retired' } }),
          Registration.countDocuments({ isDeleted: false, status: { $in: ['new', 'verified', 'needs_info'] } }),
          AuditEvent.aggregate<{ _id: string; success: number; failure: number }>([
            { $match: { action: { $in: ['login.success', 'login.failure'] }, createdAt: { $gte: since } } },
            {
              $group: {
                _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
                success: { $sum: { $cond: [{ $eq: ['$action', 'login.success'] }, 1, 0] } },
                failure: { $sum: { $cond: [{ $eq: ['$action', 'login.failure'] }, 1, 0] } },
              },
            },
            { $sort: { _id: 1 } },
          ]),
          AuditEvent.aggregate<{ _id: string; n: number }>([
            { $match: { action: 'login.success', createdAt: { $gte: since } } },
            { $group: { _id: '$clientId', n: { $sum: 1 } } },
            { $sort: { n: -1 } },
          ]),
          AuditEvent.countDocuments({ action: 'login.failure', createdAt: { $gte: new Date(Date.now() - 24 * 3600 * 1000) } }),
          mongoDb().collection('oidc_session').countDocuments({ expiresAt: { $gt: new Date() } }),
        ]);

      const days: { date: string; success: number; failure: number }[] = [];
      for (let d = new Date(since); d <= new Date(); d.setUTCDate(d.getUTCDate() + 1)) {
        const key = d.toISOString().slice(0, 10);
        const hit = loginsByDay.find((x) => x._id === key);
        days.push({ date: key, success: hit?.success ?? 0, failure: hit?.failure ?? 0 });
      }
      ok(res, {
        users: { total: users, active, pendingActivation, disabled },
        workspaces,
        applications: apps,
        pendingRegistrations: pendingRegs,
        activeSessions: sessions,
        failedLogins24h: failed,
        loginsByDay: days,
        loginsByApp: loginsByApp.map((x) => ({ clientId: x._id, logins: x.n })),
      });
    }),
  );

  const auditQuery = z.object({
    action: z.string().trim().max(80).optional(),
    actor: z.string().trim().max(254).optional(),
    result: z.enum(['success', 'failure']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  });

  router.get(
    '/audit',
    requireAdmin('read_only'),
    handle(async (req, res) => {
      const q = parse(auditQuery, req.query);
      const filter: Record<string, unknown> = {};
      if (q.action) filter.action = q.action;
      if (q.result) filter.result = q.result;
      if (q.actor) filter.$or = [{ actorEmail: q.actor.toLowerCase() }, { actorId: q.actor }];
      const [items, total] = await Promise.all([
        AuditEvent.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit),
        AuditEvent.countDocuments(filter),
      ]);
      ok(res, items, { page: q.page, limit: q.limit, total });
    }),
  );

  return router;
}
