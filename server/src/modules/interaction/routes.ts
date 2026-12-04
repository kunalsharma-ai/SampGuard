import { Router, type Request, type Response, type NextFunction } from 'express';
import passport from 'passport';
import type Provider from 'oidc-provider';
import type { InteractionResults } from 'oidc-provider';
import { z } from 'zod';
import { AppError, handle, ok, parse } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { assertNotBlocked, consume, rl } from '../../lib/rate-limit.js';
import { User } from '../../models/user.js';
import { Application } from '../../models/application.js';
import { checkAccess } from '../entitlements/service.js';
import { IP_BLOCKED_MESSAGE, ipIndex, recordHit } from '../ip-blocks/service.js';
import { enabledConnectors } from '../../connectors/registry.js';
import type { NormalisedProfile } from '../../connectors/types.js';
import { buildGrant, type Details } from './grant.js';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(256),
});


async function appName(clientId: string): Promise<string> {
  const app = await Application.findOne({ clientId }).select('name').lean<{ name?: string }>();
  return app?.name ?? clientId;
}

/**
 * Interaction endpoints used by oidc-provider (login / consent).
 * oidc-provider redirects the browser to GET /api/v1/interaction/:uid; the
 * login UI itself is the Super Workspace page /signin?uid=…, which calls the
 * JSON endpoints below. The interaction cookie is scoped to this path.
 */
export function interactionRouter(provider: Provider): Router {
  const router = Router();

  const loadDetails = async (req: Request, res: Response): Promise<Details> => {
    try {
      const details = await provider.interactionDetails(req, res);
      if (details.uid !== req.params.uid) throw new Error('uid mismatch');
      return details;
    } catch {
      throw new AppError(400, 'INTERACTION_EXPIRED', 'This sign-in link has expired. Please go back to the app and try again.');
    }
  };

  // Entry point from oidc-provider.
  router.get(
    '/:uid',
    handle(async (req, res) => {
      const details = await loadDetails(req, res);
      const uid = encodeURIComponent(details.uid);

      if (details.prompt.name === 'login') {
        return res.redirect(303, `/signin?uid=${uid}`);
      }

      // Consent: SampGuard apps are first-party — consent is implied by the
      // entitlement. Users without access see the "no access" page.
      const accountId = details.session?.accountId;
      const clientId = String(details.params.client_id);
      const user = accountId ? await User.findById(accountId) : null;
      if (!user) return res.redirect(303, `/signin?uid=${uid}`);

      const decision = await checkAccess(user, clientId);
      if (!decision.allowed) {
        await audit({ action: 'authorize.denied', result: 'failure', actorId: String(user._id), actorEmail: user.email, clientId, req, meta: { reason: decision.reason } });
        return res.redirect(303, `/no-access?uid=${uid}&app=${encodeURIComponent(await appName(clientId))}`);
      }
      const grantId = await buildGrant(provider, details, String(user._id));
      const result: InteractionResults = { consent: { grantId } };
      await provider.interactionFinished(req, res, result, { mergeWithLastSubmission: true });
      return undefined;
    }),
  );

  // Data for the sign-in page.
  router.get(
    '/:uid/details',
    handle(async (req, res) => {
      const details = await loadDetails(req, res);
      const clientId = String(details.params.client_id);
      const client = await provider.Client.find(clientId);
      ok(res, {
        uid: details.uid,
        prompt: details.prompt.name,
        client: { id: clientId, name: client?.clientName ?? (await appName(clientId)), logoUri: client?.logoUri ?? null },
        loginHint: typeof details.params.login_hint === 'string' ? details.params.login_hint : null,
        methods: enabledConnectors(),
      });
    }),
  );

  // Email + password login (Passport "password" connector).
  router.post(
    '/:uid/login',
    handle(async (req, res, next: NextFunction) => {
      const details = await loadDetails(req, res);
      const body = parse(loginSchema, req.body);
      const clientId = String(details.params.client_id);
      const ip = req.ip ?? 'unknown';

      await consume(rl().loginIp, ip);
      await assertNotBlocked(rl().loginFailEmail, body.email);

      // FR-SEC-08: IP blocked for this account (one user or a group of users).
      const target = await User.findOne({ email: body.email }).select('_id').lean();
      if (target) {
        const rule = (await ipIndex()).matchUser(ip, String(target._id));
        if (rule) {
          recordHit(rule.id);
          await audit({ action: 'login.ip_blocked', result: 'failure', actorId: String(target._id), actorEmail: body.email, clientId, req, meta: { ruleId: rule.id } });
          throw new AppError(403, 'IP_BLOCKED', IP_BLOCKED_MESSAGE);
        }
      }

      const profile = await new Promise<NormalisedProfile | false>((resolve, reject) => {
        req.body = body;
        passport.authenticate('password', { session: false }, (err: unknown, p: NormalisedProfile | false) =>
          err ? reject(err) : resolve(p),
        )(req, res, next);
      });

      if (!profile || !profile.userId) {
        await rl().loginFailEmail.penalty(body.email, 1).catch(() => undefined);
        await audit({ action: 'login.failure', result: 'failure', actorEmail: body.email, clientId, req, meta: { method: 'password' } });
        throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
      }
      await rl().loginFailEmail.delete(body.email).catch(() => undefined);

      const user = await User.findById(profile.userId);
      if (!user) throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');

      const decision = await checkAccess(user, clientId);
      if (!decision.allowed) {
        await audit({ action: 'authorize.denied', result: 'failure', actorId: String(user._id), actorEmail: user.email, clientId, req, meta: { reason: decision.reason } });
        throw new AppError(403, 'ENTITLEMENT_DENIED', `Your account does not have access to ${await appName(clientId)}.`, {
          app: await appName(clientId),
        });
      }

      const accountId = String(user._id);
      const grantId = await buildGrant(provider, details, accountId);
      user.lastLoginAt = new Date();
      await user.save();
      await audit({ action: 'login.success', actorId: accountId, actorEmail: user.email, clientId, req, meta: { method: 'password' } });

      const redirectTo = await provider.interactionResult(
        req,
        res,
        { login: { accountId, amr: ['pwd'], remember: true }, consent: { grantId } },
        { mergeWithLastSubmission: false },
      );
      ok(res, { redirectTo });
    }),
  );

  // User cancels, or chooses "back to app" on the no-access page.
  router.post(
    '/:uid/abort',
    handle(async (req, res) => {
      await loadDetails(req, res);
      const redirectTo = await provider.interactionResult(
        req,
        res,
        { error: 'access_denied', error_description: 'The user cancelled sign-in or has no access to this application.' },
        { mergeWithLastSubmission: false },
      );
      ok(res, { redirectTo });
    }),
  );

  return router;
}
