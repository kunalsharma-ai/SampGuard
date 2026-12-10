import { Router } from 'express';
import { z } from 'zod';
import { AppError, parse } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { hashPassword, passwordPolicyErrors, verifyPassword, PASSWORD_MAX } from '../../lib/password.js';
import { mongoDb } from '../../db/mongo.js';
import { revokeAllForAccount } from '../../oidc/adapter.js';
import { User } from '../../models/user.js';
import { handle, ok } from '../../lib/http.js';
import { requireToken } from '../../middleware/require-token.js';
import { WORKSPACE_CLIENT_ID } from '../../oidc/built-in-clients.js';
import { Application } from '../../models/application.js';
import { accessibleApps } from '../access/service.js';

/** Super Workspace API (token issued to sampguard-workspace). */
export function meRouter(): Router {
  const router = Router();
  router.use(requireToken(WORKSPACE_CLIENT_ID));

  router.get(
    '/',
    handle(async (req, res) => {
      const user = req.auth!.user;
      ok(res, {
        id: String(user._id),
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl ?? null,
        consoleRole: user.consoleRole ?? null,
        logins: user.identities.map((i) => ({ provider: i.provider, email: i.email ?? null, linkedAt: i.linkedAt, lastUsedAt: i.lastUsedAt ?? null })),
      });
    }),
  );

  // FR-WSP-01: launcher tiles — only apps the user is entitled to.
  router.get(
    '/apps',
    handle(async (req, res) => {
      const access = await accessibleApps(req.auth!.user);
      const apps = await Application.find({ clientId: { $in: [...access.keys()] }, isDeleted: false, status: { $in: ['active', 'maintenance'] } })
        .select('name clientId description logoUrl launchUrl status')
        .sort({ name: 1 })
        .lean();
      ok(
        res,
        apps.map((a) => ({
          clientId: a.clientId,
          name: a.name,
          description: a.description ?? '',
          logoUrl: a.logoUrl ?? null,
          launchUrl: a.launchUrl ?? null,
          status: a.status,
          roles: access.get(a.clientId) ?? [],
        })),
      );
    }),
  );

  // FR-WSP-03: change password (signs out every other session).
  router.post(
    '/password',
    handle(async (req, res) => {
      const body = parse(
        z.object({ currentPassword: z.string().min(1).max(PASSWORD_MAX), newPassword: z.string().min(1).max(PASSWORD_MAX) }),
        req.body,
      );
      const user = await User.findById(req.auth!.user._id).select('+passwordHash');
      if (!user?.passwordHash || !(await verifyPassword(user.passwordHash, body.currentPassword))) {
        throw new AppError(400, 'INVALID_CREDENTIALS', 'Your current password is incorrect.');
      }
      const errors = passwordPolicyErrors(body.newPassword, { email: user.email, name: user.name });
      if (errors.length) throw new AppError(400, 'WEAK_PASSWORD', errors[0]!, errors);
      user.passwordHash = await hashPassword(body.newPassword);
      await user.save();
      await revokeAllForAccount(mongoDb(), String(user._id));
      await audit({ action: 'user.password_changed', actorId: String(user._id), actorEmail: user.email, targetType: 'user', targetId: String(user._id), req });
      ok(res, { changed: true });
    }),
  );

  return router;
}
