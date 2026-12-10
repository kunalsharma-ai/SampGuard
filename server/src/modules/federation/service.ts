import { Types } from 'mongoose';
import { config } from '../../config/index.js';
import { redis } from '../../db/redis.js';
import { randomToken } from '../../lib/crypto.js';
import { createHash } from 'node:crypto';
import { openSecret } from '../../lib/secrets.js';
import { LoginProvider, type LoginProviderFields } from '../../models/login-provider.js';
import { Application } from '../../models/application.js';
import { User, type UserDoc } from '../../models/user.js';
import { CATALOG } from './catalog.js';
import { FederationError, authorizeUrl, exchangeCode, readProfile, type FederatedProfile, type ProviderRecord } from './client.js';

const STATE_TTL = 10 * 60; // seconds the user has to finish at the provider
const DONE_TTL = 2 * 60;
const stateKey = (s: string) => `fed:state:${s}`;
const doneKey = (t: string) => `fed:done:${t}`;

export const callbackUrl = (key: string) => `${config().PUBLIC_URL}/api/v1/federation/callback/${encodeURIComponent(key)}`;

interface PendingState {
  uid: string;
  key: string;
  clientId: string;
  nonce: string;
  verifier: string;
}

export interface DoneTicket {
  uid: string;
  userId: string;
  provider: string;
  created: boolean;
}

/** Providers a sign-in page may offer for this app, in display order (no secrets). */
/** Enabled login methods offered for an app (every enabled one when no app is given), in button order. */
export async function providersForClient(clientId?: string) {
  const app = clientId ? await Application.findOne({ clientId, isDeleted: false }).select('enabledProviders').lean<{ enabledProviders?: string[] }>() : null;
  const allowed = app?.enabledProviders?.length ? new Set(app.enabledProviders) : null;
  const list = await LoginProvider.find({ enabled: true }).sort({ order: 1, displayName: 1 }).lean<LoginProviderFields[]>();
  return list
    .filter((p) => !allowed || allowed.has(p.key))
    .map((p) => ({ key: p.key, type: p.type, displayName: p.displayName }));
}

async function loadProvider(key: string): Promise<LoginProviderFields & { secretEnc?: string }> {
  const p = await LoginProvider.findOne({ key }).select('+secretEnc').lean<LoginProviderFields & { secretEnc?: string }>();
  if (!p || !p.enabled || p.type === 'password') throw new FederationError('PROVIDER_DISABLED', 'This sign-in option is not available.');
  return p;
}

const asRecord = (p: LoginProviderFields): ProviderRecord => ({ key: p.key, type: p.type, clientId: p.clientId, settings: p.settings ?? {} });

/** Step 1: build the provider URL for an interaction. */
export async function startFederation(uid: string, key: string, clientId: string, loginHint?: string): Promise<string> {
  const offered = await providersForClient(clientId);
  if (!offered.some((o) => o.key === key)) throw new FederationError('PROVIDER_DISABLED', 'This sign-in option is not available for this app.');
  const p = await loadProvider(key);
  const state = randomToken(24);
  const nonce = randomToken(24);
  const verifier = randomToken(48);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const pending: PendingState = { uid, key, clientId, nonce, verifier };
  await redis().set(stateKey(state), JSON.stringify(pending), 'EX', STATE_TTL);
  return authorizeUrl(asRecord(p), { redirectUri: callbackUrl(key), state, nonce, codeChallenge: challenge, loginHint });
}

/**
 * Step 2 (provider → us): verify state, exchange the code, read the profile,
 * find/link/create the user, and hand back a one-time ticket for the
 * interaction. The interaction cookie is checked in step 3, so a response
 * started in another browser cannot finish here (login CSRF).
 */
export async function finishFederation(
  key: string,
  q: { code?: string; state?: string; error?: string; error_description?: string; user?: string },
): Promise<{ uid?: string; ticket?: string; error?: FederationError }> {
  if (!q.state) return { error: new FederationError('STATE_MISSING', 'The sign-in response is incomplete. Please try again.') };
  const raw = await redis().getdel(stateKey(q.state));
  if (!raw) return { error: new FederationError('STATE_EXPIRED', 'This sign-in attempt expired. Please try again.') };
  const pending = JSON.parse(raw) as PendingState;
  if (pending.key !== key) return { uid: pending.uid, error: new FederationError('STATE_MISMATCH', 'The sign-in response does not match this attempt.') };
  if (q.error) {
    const cancelled = q.error === 'access_denied' || q.error === 'user_cancelled_authorize';
    return { uid: pending.uid, error: new FederationError(cancelled ? 'CANCELLED' : 'PROVIDER_ERROR', cancelled ? 'Sign-in was cancelled.' : 'The provider reported an error. Please try again.') };
  }
  if (!q.code) return { uid: pending.uid, error: new FederationError('CODE_MISSING', 'The sign-in response is incomplete. Please try again.') };

  try {
    const p = await loadProvider(key);
    if (!p.secretEnc) throw new FederationError('NOT_CONFIGURED', 'This sign-in option is not fully configured.');
    const record = asRecord(p);
    const tokens = await exchangeCode(record, openSecret(p.secretEnc), { code: q.code, redirectUri: callbackUrl(key), codeVerifier: pending.verifier });
    const profile = await readProfile(record, tokens, { nonce: pending.nonce, appleUser: q.user });
    const { user, created } = await resolveUser(p, profile);
    const ticket = randomToken(24);
    const done: DoneTicket = { uid: pending.uid, userId: String(user._id), provider: key, created };
    await redis().set(doneKey(ticket), JSON.stringify(done), 'EX', DONE_TTL);
    return { uid: pending.uid, ticket };
  } catch (err) {
    return { uid: pending.uid, error: err instanceof FederationError ? err : new FederationError('PROVIDER_ERROR', 'Sign-in failed. Please try again.') };
  }
}

export async function redeemTicket(ticket: string): Promise<DoneTicket | null> {
  const raw = await redis().getdel(doneKey(ticket));
  return raw ? (JSON.parse(raw) as DoneTicket) : null;
}

/**
 * Account matching rules (prevents account takeover through unverified emails):
 * 1. Same provider + subject → that user.
 * 2. Email from the provider is VERIFIED and a user has that email:
 *    - user's email is verified → link this login to the user;
 *    - user only has unverified social logins → the verified owner takes the
 *      account and those unproven logins are removed.
 * 3. Email unverified but already used → refuse ("sign in the usual way").
 * 4. New email → create the user (if this provider allows sign-up).
 */
/** Profile fields the user does not have yet (never overwrites what is there). */
function fillBlanks(user: { avatarUrl?: string | null; givenName?: string | null; familyName?: string | null }, profile: FederatedProfile) {
  const out: Record<string, string> = {};
  if (!user.avatarUrl && profile.avatarUrl) out.avatarUrl = profile.avatarUrl;
  if (!user.givenName && profile.givenName) out.givenName = profile.givenName.slice(0, 80);
  if (!user.familyName && profile.familyName) out.familyName = profile.familyName.slice(0, 80);
  return out;
}

export async function resolveUser(p: LoginProviderFields, profile: FederatedProfile): Promise<{ user: UserDoc; created: boolean }> {
  const now = new Date();
  const byIdentity = await User.findOne({ identities: { $elemMatch: { provider: p.key, subject: profile.subject } } });
  if (byIdentity) {
    await User.updateOne(
      { _id: byIdentity._id, identities: { $elemMatch: { provider: p.key, subject: profile.subject } } },
      { $set: { 'identities.$.lastUsedAt': now, ...fillBlanks(byIdentity, profile) } },
    );
    return { user: byIdentity, created: false };
  }

  if (!profile.email) throw new FederationError('EMAIL_REQUIRED', `Your ${CATALOG[p.type].label} account did not share an email address. Please use another sign-in option.`);

  const identity = { provider: p.key, subject: profile.subject, email: profile.email, emailVerified: profile.emailVerified, linkedAt: now, lastUsedAt: now };
  const existing = await User.findOne({ email: profile.email }).select('+passwordHash');
  if (existing) {
    if (!profile.emailVerified) {
      throw new FederationError('ACCOUNT_EXISTS', `An account with ${profile.email} already exists. Sign in with your usual method.`);
    }
    if (existing.status === 'disabled' || existing.status === 'locked') throw new FederationError('ACCOUNT_DISABLED', 'This account is disabled. Contact your administrator.');
    const provenOwner = existing.emailVerified || Boolean(existing.passwordHash);
    if (!provenOwner) {
      // Only unverified social logins existed: they never proved they own this email.
      existing.set('identities', existing.identities.filter((i) => i.emailVerified));
    }
    existing.identities.push(identity);
    existing.emailVerified = true;
    if (existing.status === 'pending_activation') {
      existing.status = 'active';
      existing.set('activation', undefined);
    }
    existing.set(fillBlanks(existing, profile));
    await existing.save();
    return { user: existing, created: false };
  }

  if (!p.allowSignup) throw new FederationError('SIGNUP_DISABLED', `No account found for ${profile.email}. Ask your administrator to invite you.`);
  const user = await User.create({
    email: profile.email,
    name: profile.name || profile.email.split('@')[0],
    avatarUrl: profile.avatarUrl,
    givenName: profile.givenName,
    familyName: profile.familyName,
    status: 'active',
    emailVerified: profile.emailVerified,
    identities: [identity],
  });
  return { user, created: true };
}

export const userObjectId = (id: string) => new Types.ObjectId(id);
