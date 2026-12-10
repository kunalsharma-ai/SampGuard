import type { FindAccount } from 'oidc-provider';
import { Types } from 'mongoose';
import { User, type UserDoc } from '../models/user.js';
import { checkAccess } from '../modules/access/service.js';
import { ipIndex, recordHit } from '../modules/ip-blocks/service.js';
import { identityProviderFromAmr } from '../modules/federation/broker.js';

/** Routes where the caller is the user's browser (not an app server). */
const BROWSER_ROUTES = new Set(['authorization', 'resume', 'end_session', 'end_session_confirm']);

async function loadUser(id: string): Promise<UserDoc | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  return User.findById(id);
}

/**
 * Called by oidc-provider on authorization, token issue, refresh and userinfo.
 * Returning undefined makes the provider reject the request — so a disabled
 * user, or a user whose access to this app was revoked, cannot get or refresh
 * tokens (FR-ENT-04, FR-SEC-04).
 */
export const findAccount: FindAccount = async (ctx, sub) => {
  const user = await loadUser(sub);
  if (!user || user.status !== 'active') return undefined;

  // FR-SEC-08: an IP blocked for this user cannot reuse an existing SSO
  // session either. Token/refresh calls come from app servers, so they are
  // not IP-checked here (entitlement and status checks still apply).
  if (ctx.oidc && BROWSER_ROUTES.has(ctx.oidc.route)) {
    const rule = (await ipIndex()).matchUser(ctx.ip, sub);
    if (rule) {
      recordHit(rule.id);
      return undefined;
    }
  }

  const clientId = ctx.oidc?.client?.clientId;
  // Sign-in time (browser): first use of an open app is recorded; refresh/token calls only check.
  const decision = clientId ? await checkAccess(user, clientId, { record: Boolean(ctx.oidc && BROWSER_ROUTES.has(ctx.oidc.route)) }) : undefined;
  if (decision && !decision.allowed) return undefined;

  // amr of this sign-in: from the code / refresh token at the token endpoint, from the session in the browser.
  const e = ctx.oidc?.entities as { AuthorizationCode?: { amr?: string[] }; RefreshToken?: { amr?: string[] }; Session?: { amr?: string[] } } | undefined;
  const identityProvider = identityProviderFromAmr(e?.AuthorizationCode?.amr ?? e?.RefreshToken?.amr ?? e?.Session?.amr);

  return {
    accountId: sub,
    async claims() {
      return {
        sub,
        email: user.email,
        email_verified: Boolean(user.emailVerified),
        name: user.name,
        given_name: user.givenName ?? undefined,
        family_name: user.familyName ?? undefined,
        identity_provider: identityProvider,
        updated_at: Math.floor(new Date(user.get('updatedAt') ?? Date.now()).getTime() / 1000),
        picture: user.avatarUrl ?? undefined,
        app_roles: decision?.roles ?? [],
      };
    },
  };
};

/** Extra claims embedded in JWT access tokens. */
export async function accessTokenClaims(accountId: string, clientId: string) {
  const user = await loadUser(accountId);
  if (!user) return undefined;
  const decision = await checkAccess(user, clientId);
  if (!decision.allowed) return undefined;
  return {
    email: user.email,
    app_roles: decision.roles,
  };
}
