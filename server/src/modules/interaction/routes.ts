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
import { checkAccess, type AccessDecision } from '../access/service.js';
import { IP_BLOCKED_MESSAGE, ipIndex, recordHit } from '../ip-blocks/service.js';
import { providersForClient, redeemTicket, startFederation } from '../federation/service.js';
import { FederationError } from '../federation/client.js';
import { amrForProvider, pickHint } from '../federation/broker.js';
import type { NormalisedProfile } from '../../connectors/types.js';
import { buildGrant, type Details } from './grant.js';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(256),
});


const DENY_MESSAGE: Record<string, (app: string) => string> = {
  NOT_ADMIN: () => 'Only SampGuard administrators can open the Admin Console.',
  APP_UNAVAILABLE: (app) => `${app} is not available right now.`,
  ACCESS_REQUESTED: (app) => `Your request to use ${app} is waiting for an administrator.`,
  ACCESS_REVOKED: (app) => `Your access to ${app} was removed. Contact your administrator.`,
  NO_ACCESS: (app) => `Your account does not have access to ${app} yet. We have asked an administrator to approve it.`,
  USER_INACTIVE: () => 'Your account is not active.',
};
const denyMessage = (d: AccessDecision, app: string) => (DENY_MESSAGE[d.reason ?? 'NO_ACCESS'] ?? DENY_MESSAGE.NO_ACCESS!)(app);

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
        // Provider hint (kc_idp_hint / idp_hint): skip the sign-in page and go straight to that provider.
        const hint = pickHint(details.params, await providersForClient(String(details.params.client_id)));
        if (hint) return res.redirect(303, `/api/v1/interaction/${uid}/federated/${encodeURIComponent(hint)}`);
        return res.redirect(303, `/signin?uid=${uid}`);
      }

      // Consent: SampGuard apps are first-party — consent is implied by the
      // entitlement. Users without access see the "no access" page.
      const accountId = details.session?.accountId;
      const clientId = String(details.params.client_id);
      const user = accountId ? await User.findById(accountId) : null;
      if (!user) return res.redirect(303, `/signin?uid=${uid}`);

      const decision = await checkAccess(user, clientId, { record: true });
      if (!decision.allowed) {
        await audit({ action: 'authorize.denied', result: 'failure', actorId: String(user._id), actorEmail: user.email, clientId, req, meta: { reason: decision.reason } });
        const name = await appName(clientId);
        return res.redirect(303, `/no-access?uid=${uid}&app=${encodeURIComponent(name)}&message=${encodeURIComponent(denyMessage(decision, name))}`);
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
        providers: await providersForClient(clientId),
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
      if (!(await providersForClient(clientId)).some((p) => p.type === 'password')) {
        throw new AppError(403, 'METHOD_DISABLED', 'Email and password sign-in is turned off for this app.');
      }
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

      const decision = await checkAccess(user, clientId, { record: true });
      if (!decision.allowed) {
        await audit({ action: 'authorize.denied', result: 'failure', actorId: String(user._id), actorEmail: user.email, clientId, req, meta: { reason: decision.reason } });
        const name = await appName(clientId);
        throw new AppError(403, 'ACCESS_DENIED', denyMessage(decision, name), { app: name, reason: decision.reason });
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

  // Social / company login, step 3: the browser comes back with a one-time
  // ticket. The interaction cookie proves it is the same browser that started.
  router.get(
    '/:uid/federated/complete',
    handle(async (req, res) => {
      const uidParam = encodeURIComponent(String(req.params.uid));
      const fail = (code: string, message: string) =>
        res.redirect(303, `/signin?${new URLSearchParams({ uid: String(req.params.uid), error: code, message }).toString()}`);
      let details: Details;
      try {
        details = await loadDetails(req, res);
      } catch {
        return res.redirect(303, `/signin?${new URLSearchParams({ error: 'INTERACTION_EXPIRED', message: 'This sign-in expired. Please go back to the app and try again.' }).toString()}`);
      }
      const ticket = await redeemTicket(String(req.query.t ?? '').slice(0, 200));
      if (!ticket || ticket.uid !== details.uid) return fail('TICKET_INVALID', 'This sign-in attempt is no longer valid. Please try again.');

      const clientId = String(details.params.client_id);
      const user = await User.findById(ticket.userId);
      if (!user || user.status !== 'active') return fail('ACCOUNT_DISABLED', 'This account is not active. Contact your administrator.');

      const ip = req.ip ?? 'unknown';
      const rule = (await ipIndex()).matchUser(ip, String(user._id));
      if (rule) {
        recordHit(rule.id);
        await audit({ action: 'login.ip_blocked', result: 'failure', actorId: String(user._id), actorEmail: user.email, clientId, req, meta: { ruleId: rule.id, method: ticket.provider } });
        return fail('IP_BLOCKED', IP_BLOCKED_MESSAGE);
      }

      const decision = await checkAccess(user, clientId, { record: true });
      if (!decision.allowed) {
        await audit({ action: 'authorize.denied', result: 'failure', actorId: String(user._id), actorEmail: user.email, clientId, req, meta: { reason: decision.reason, method: ticket.provider } });
        const name = await appName(clientId);
        return res.redirect(303, `/no-access?uid=${uidParam}&app=${encodeURIComponent(name)}&message=${encodeURIComponent(denyMessage(decision, name))}`);
      }

      const accountId = String(user._id);
      const grantId = await buildGrant(provider, details, accountId);
      user.lastLoginAt = new Date();
      await user.save();
      await audit({ action: ticket.created ? 'user.signed_up' : 'login.success', actorId: accountId, actorEmail: user.email, clientId, req, meta: { method: ticket.provider } });
      await provider.interactionFinished(req, res, { login: { accountId, amr: amrForProvider(ticket.provider), remember: true }, consent: { grantId } }, { mergeWithLastSubmission: false });
      return undefined;
    }),
  );

  // Social / company login, step 1: send the browser to the provider.
  router.get(
    '/:uid/federated/:key',
    handle(async (req, res) => {
      const details = await loadDetails(req, res);
      await consume(rl().loginIp, req.ip ?? 'unknown');
      const clientId = String(details.params.client_id);
      try {
        const hint = typeof details.params.login_hint === 'string' ? details.params.login_hint : undefined;
        const url = await startFederation(details.uid, String(req.params.key).toLowerCase(), clientId, hint);
        return res.redirect(303, url);
      } catch (err) {
        const e = err instanceof FederationError ? err : new FederationError('PROVIDER_ERROR', 'This sign-in option is not available right now.');
        return res.redirect(303, `/signin?${new URLSearchParams({ uid: details.uid, error: e.code, message: e.message }).toString()}`);
      }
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
