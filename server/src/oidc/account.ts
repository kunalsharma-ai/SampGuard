import type { FindAccount } from 'oidc-provider';
import { Types } from 'mongoose';
import { User, type UserDoc } from '../models/user.js';
import { checkAccess } from '../modules/entitlements/service.js';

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

  const clientId = ctx.oidc?.client?.clientId;
  const decision = clientId ? await checkAccess(user, clientId) : undefined;
  if (decision && !decision.allowed) return undefined;

  return {
    accountId: sub,
    async claims() {
      return {
        sub,
        email: user.email,
        email_verified: Boolean(user.emailVerified),
        name: user.name,
        updated_at: Math.floor(new Date(user.get('updatedAt') ?? Date.now()).getTime() / 1000),
        workspace_id: decision?.workspaceId,
        workspace_role: decision?.workspaceRole,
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
    workspace_id: decision.workspaceId,
    workspace_role: decision.workspaceRole,
    app_roles: decision.roles,
  };
}
