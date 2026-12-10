import { Types } from 'mongoose';
import { AppAccess } from '../../models/app-access.js';
import { Application } from '../../models/application.js';
import { CONSOLE_CLIENT_ID, WORKSPACE_CLIENT_ID } from '../../oidc/built-in-clients.js';

export interface UserLike {
  _id: Types.ObjectId | string;
  status?: string | null;
  consoleRole?: string | null;
}

export interface AppLike {
  clientId: string;
  status?: string | null;
  accessPolicy?: string | null;
  roles?: string[] | null;
  defaultRole?: string | null;
}

export interface AccessLike {
  status?: string | null;
  roles?: string[] | null;
  validUntil?: Date | null;
}

export type DenyReason = 'USER_INACTIVE' | 'NOT_ADMIN' | 'APP_UNAVAILABLE' | 'NO_ACCESS' | 'ACCESS_REQUESTED' | 'ACCESS_REVOKED';

export interface AccessDecision {
  allowed: boolean;
  reason?: DenyReason;
  roles: string[];
  /** true when access is allowed only because the app is open — the caller records it. */
  autoGrant?: boolean;
}

const USABLE = ['active', 'maintenance'] as const;
const USABLE_APP = new Set<string>(USABLE);

export const defaultRoleOf = (app: AppLike): string[] => {
  const r = app.defaultRole || app.roles?.[0];
  return r ? [r] : [];
};

/**
 * Pure decision (unit-tested): may this user use this client?
 * 1. Console → needs an internal admin role.
 * 2. SampGuard portal → any active user.
 * 3. Consumer app → app must be usable; an explicit record wins
 *    (active = yes, revoked/requested = no); with no record an "open" app lets
 *    the user in (autoGrant), a "restricted" app does not.
 */
export function decideAccess(user: UserLike, clientId: string, app: AppLike | null, access: AccessLike | null, now: Date = new Date()): AccessDecision {
  if (user.status !== 'active') return { allowed: false, reason: 'USER_INACTIVE', roles: [] };

  if (clientId === CONSOLE_CLIENT_ID) {
    return user.consoleRole ? { allowed: true, roles: [user.consoleRole] } : { allowed: false, reason: 'NOT_ADMIN', roles: [] };
  }
  if (clientId === WORKSPACE_CLIENT_ID) return { allowed: true, roles: [] };

  if (!app || !USABLE_APP.has(app.status ?? '')) return { allowed: false, reason: 'APP_UNAVAILABLE', roles: [] };

  if (access) {
    const expired = Boolean(access.validUntil && access.validUntil <= now);
    if (access.status === 'active' && !expired) return { allowed: true, roles: access.roles?.length ? access.roles : defaultRoleOf(app) };
    if (access.status === 'revoked' || expired) return { allowed: false, reason: 'ACCESS_REVOKED', roles: [] };
    if (access.status === 'requested') {
      // An app that became open later lets waiting users straight in.
      return app.accessPolicy === 'open' ? { allowed: true, roles: defaultRoleOf(app), autoGrant: true } : { allowed: false, reason: 'ACCESS_REQUESTED', roles: [] };
    }
  }
  if (app.accessPolicy === 'open') return { allowed: true, roles: defaultRoleOf(app), autoGrant: true };
  return { allowed: false, reason: 'NO_ACCESS', roles: [] };
}

async function loadApp(clientId: string): Promise<AppLike | null> {
  return Application.findOne({ clientId, isDeleted: false }).select('clientId status accessPolicy roles defaultRole').lean<AppLike>();
}

/**
 * Loads app + access record and decides. With `record: true` (sign-in time):
 * - open app, first use → saves an active access record (source "self")
 * - restricted app, no record → saves a "requested" record so admins see it
 */
export async function checkAccess(user: UserLike, clientId: string, opts: { record?: boolean } = {}): Promise<AccessDecision> {
  if (clientId === CONSOLE_CLIENT_ID || clientId === WORKSPACE_CLIENT_ID) return decideAccess(user, clientId, null, null);
  const userId = new Types.ObjectId(String(user._id));
  const [app, access] = await Promise.all([loadApp(clientId), AppAccess.findOne({ userId, clientId }).lean<AccessLike>()]);
  const decision = decideAccess(user, clientId, app, access);

  if (opts.record && app) {
    if (decision.allowed && decision.autoGrant) {
      await AppAccess.updateOne(
        { userId, clientId },
        { $set: { status: 'active', roles: decision.roles, source: 'self' } },
        { upsert: true },
      );
    } else if (!decision.allowed && decision.reason === 'NO_ACCESS') {
      await AppAccess.updateOne({ userId, clientId }, { $setOnInsert: { status: 'requested', roles: [], source: 'self' } }, { upsert: true });
    }
  }
  return decision;
}

/** Apps the user can open from the portal: active records + open apps. */
export async function accessibleApps(user: UserLike): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (user.status !== 'active') return result;
  const userId = new Types.ObjectId(String(user._id));
  const [records, apps] = await Promise.all([
    AppAccess.find({ userId }).lean<(AccessLike & { clientId: string })[]>(),
    Application.find({ isDeleted: false, status: { $in: [...USABLE] } }).select('clientId status accessPolicy roles defaultRole').lean<AppLike[]>(),
  ]);
  const byClient = new Map(records.map((r) => [r.clientId, r]));
  for (const app of apps) {
    const d = decideAccess(user, app.clientId, app, byClient.get(app.clientId) ?? null);
    if (d.allowed) result.set(app.clientId, d.roles);
  }
  return result;
}
