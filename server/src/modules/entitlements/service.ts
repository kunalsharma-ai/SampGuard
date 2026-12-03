import { Types } from 'mongoose';
import { Entitlement } from '../../models/entitlement.js';
import { CONSOLE_CLIENT_ID, WORKSPACE_CLIENT_ID } from '../../oidc/built-in-clients.js';

export interface MembershipLike {
  workspaceId: Types.ObjectId | string;
  role?: string | null;
}

export interface UserLike {
  _id: Types.ObjectId | string;
  status?: string | null;
  consoleRole?: string | null;
  memberships?: MembershipLike[] | null;
}

export interface EntitlementLike {
  workspaceId: Types.ObjectId | string;
  clientId: string;
  userId?: Types.ObjectId | string | null;
  roles?: string[] | null;
  status?: string | null;
  validUntil?: Date | null;
}

export interface AccessDecision {
  allowed: boolean;
  reason?: 'USER_INACTIVE' | 'NO_ENTITLEMENT' | 'NOT_ADMIN';
  workspaceId?: string;
  workspaceRole?: string;
  roles: string[];
}

/**
 * Pure decision function (unit-tested): may this user use this client?
 * - Console: requires a console role.
 * - Workspace portal: any active user.
 * - Other apps: an active, unexpired entitlement for one of the user's
 *   workspaces that targets the whole workspace or this user.
 */
export function decideAccess(
  user: UserLike,
  clientId: string,
  entitlements: EntitlementLike[],
  now: Date = new Date(),
): AccessDecision {
  if (user.status !== 'active') return { allowed: false, reason: 'USER_INACTIVE', roles: [] };

  if (clientId === CONSOLE_CLIENT_ID) {
    return user.consoleRole
      ? { allowed: true, roles: [user.consoleRole] }
      : { allowed: false, reason: 'NOT_ADMIN', roles: [] };
  }

  const memberships = user.memberships ?? [];
  if (clientId === WORKSPACE_CLIENT_ID) {
    const first = memberships[0];
    return {
      allowed: true,
      roles: [],
      workspaceId: first ? String(first.workspaceId) : undefined,
      workspaceRole: first?.role ?? undefined,
    };
  }

  const userId = String(user._id);
  for (const m of memberships) {
    const wsId = String(m.workspaceId);
    const matches = entitlements.filter(
      (e) =>
        e.clientId === clientId &&
        String(e.workspaceId) === wsId &&
        (e.status ?? 'active') === 'active' &&
        (!e.validUntil || e.validUntil > now) &&
        (!e.userId || String(e.userId) === userId),
    );
    if (matches.length > 0) {
      const roles = [...new Set(matches.flatMap((e) => e.roles ?? []))];
      return { allowed: true, roles, workspaceId: wsId, workspaceRole: m.role ?? 'member' };
    }
  }
  return { allowed: false, reason: 'NO_ENTITLEMENT', roles: [] };
}

/** Loads the relevant entitlements and applies decideAccess. */
export async function checkAccess(user: UserLike, clientId: string): Promise<AccessDecision> {
  const workspaceIds = (user.memberships ?? []).map((m) => m.workspaceId);
  const entitlements =
    clientId === CONSOLE_CLIENT_ID || clientId === WORKSPACE_CLIENT_ID || workspaceIds.length === 0
      ? []
      : await Entitlement.find({ clientId, workspaceId: { $in: workspaceIds }, status: 'active' }).lean();
  return decideAccess(user, clientId, entitlements as EntitlementLike[]);
}

/** All client IDs the user can open (for the Super Workspace launcher). */
export async function entitledClientIds(user: UserLike): Promise<Map<string, AccessDecision>> {
  const result = new Map<string, AccessDecision>();
  const workspaceIds = (user.memberships ?? []).map((m) => m.workspaceId);
  if (workspaceIds.length === 0 || user.status !== 'active') return result;
  const all = (await Entitlement.find({ workspaceId: { $in: workspaceIds }, status: 'active' }).lean()) as EntitlementLike[];
  for (const clientId of new Set(all.map((e) => e.clientId))) {
    const d = decideAccess(user, clientId, all);
    if (d.allowed) result.set(clientId, d);
  }
  return result;
}
