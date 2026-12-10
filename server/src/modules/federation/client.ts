import { SignJWT, createRemoteJWKSet, importPKCS8, jwtVerify, type JWTPayload } from 'jose';
import { CATALOG, type Endpoints, type ProviderSettings } from './catalog.js';
import type { ProviderType } from '../../models/login-provider.js';

/**
 * A small OAuth 2.0 / OpenID Connect client for upstream login providers.
 * Written on fetch + jose (already a dependency) so every provider follows the
 * same audited path: state + nonce + PKCE (where supported), exact redirect
 * URI, ID-token signature/issuer/audience/nonce checks, no tokens logged or stored.
 */
export interface ProviderRecord {
  key: string;
  type: ProviderType;
  clientId?: string | null;
  settings?: ProviderSettings | null;
}

export interface FederatedProfile {
  subject: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  givenName?: string;
  familyName?: string;
  avatarUrl?: string;
}

export class FederationError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT = 10_000;
const DISCOVERY_TTL = 60 * 60 * 1000;
const discoveryCache = new Map<string, { at: number; ep: Endpoints }>();
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

const jwksFor = (url: string) => {
  let set = jwksCache.get(url);
  if (!set) {
    set = createRemoteJWKSet(new URL(url), { timeoutDuration: TIMEOUT, cooldownDuration: 30_000 });
    jwksCache.set(url, set);
  }
  return set;
};

async function getJson(url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT), headers: { accept: 'application/json', ...(init.headers ?? {}) } });
  const text = await res.text();
  let body: Record<string, unknown>;
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new FederationError('PROVIDER_BAD_RESPONSE', `Unexpected response from ${new URL(url).host}.`);
  }
  if (!res.ok) {
    const desc = String(body.error_description ?? body.error ?? res.status).slice(0, 200);
    throw new FederationError('PROVIDER_ERROR', `${new URL(url).host} refused the request: ${desc}`);
  }
  return body;
}

/** Endpoints for a provider (generic OIDC: from its discovery document, cached 1 h). */
export async function endpointsFor(p: ProviderRecord): Promise<Endpoints> {
  const info = CATALOG[p.type];
  if (info.endpoints) return info.endpoints(p.settings ?? {});
  const issuer = (p.settings?.issuer ?? '').replace(/\/+$/, '');
  if (!/^https:\/\//.test(issuer)) throw new FederationError('NOT_CONFIGURED', 'Issuer URL must start with https://');
  const hit = discoveryCache.get(issuer);
  if (hit && Date.now() - hit.at < DISCOVERY_TTL) return hit.ep;
  const doc = await getJson(`${issuer}/.well-known/openid-configuration`);
  if (doc.issuer !== issuer && doc.issuer !== `${issuer}/`) throw new FederationError('PROVIDER_BAD_RESPONSE', 'Discovery document issuer does not match the configured issuer.');
  const ep: Endpoints = {
    authorize: String(doc.authorization_endpoint ?? ''),
    token: String(doc.token_endpoint ?? ''),
    jwks: String(doc.jwks_uri ?? ''),
    userinfo: doc.userinfo_endpoint ? String(doc.userinfo_endpoint) : undefined,
    issuer: String(doc.issuer),
  };
  if (!ep.authorize.startsWith('https://') || !ep.token.startsWith('https://') || !ep.jwks?.startsWith('https://')) {
    throw new FederationError('PROVIDER_BAD_RESPONSE', 'Discovery document is missing https endpoints.');
  }
  discoveryCache.set(issuer, { at: Date.now(), ep });
  return ep;
}

/** Apple uses a short-lived ES256 JWT as the client secret, signed with the .p8 key. */
async function appleClientSecret(p: ProviderRecord, privateKeyPem: string): Promise<string> {
  const { teamId, keyId } = p.settings ?? {};
  if (!teamId || !keyId || !p.clientId) throw new FederationError('NOT_CONFIGURED', 'Apple needs Services ID, Team ID, Key ID and the .p8 key.');
  const key = await importPKCS8(privateKeyPem.replace(/\\n/g, '\n').trim(), 'ES256');
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: keyId })
    .setIssuer(teamId)
    .setSubject(p.clientId)
    .setAudience('https://appleid.apple.com')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key);
}

export function scopesFor(p: ProviderRecord): string {
  return (p.type === 'oidc' && p.settings?.scopes) || CATALOG[p.type].scopes;
}

export async function authorizeUrl(
  p: ProviderRecord,
  args: { redirectUri: string; state: string; nonce: string; codeChallenge?: string; loginHint?: string },
): Promise<string> {
  const info = CATALOG[p.type];
  const ep = await endpointsFor(p);
  if (!p.clientId) throw new FederationError('NOT_CONFIGURED', `${info.label} has no Client ID yet.`);
  const url = new URL(ep.authorize);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', p.clientId);
  url.searchParams.set('redirect_uri', args.redirectUri);
  url.searchParams.set('scope', scopesFor(p));
  url.searchParams.set('state', args.state);
  if (info.oidc) url.searchParams.set('nonce', args.nonce);
  if (info.pkce && args.codeChallenge) {
    url.searchParams.set('code_challenge', args.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }
  if (info.responseMode) url.searchParams.set('response_mode', info.responseMode);
  if (p.type === 'google') url.searchParams.set('prompt', 'select_account');
  if (p.type === 'microsoft') url.searchParams.set('prompt', 'select_account');
  if (p.type === 'zoho') url.searchParams.set('access_type', 'online');
  if (args.loginHint && (p.type === 'google' || p.type === 'microsoft' || p.type === 'oidc')) url.searchParams.set('login_hint', args.loginHint);
  return url.toString();
}

export async function exchangeCode(
  p: ProviderRecord,
  secret: string,
  args: { code: string; redirectUri: string; codeVerifier?: string },
): Promise<Record<string, unknown>> {
  const info = CATALOG[p.type];
  const ep = await endpointsFor(p);
  const clientSecret = p.type === 'apple' ? await appleClientSecret(p, secret) : secret;
  const body = new URLSearchParams({ grant_type: 'authorization_code', code: args.code, redirect_uri: args.redirectUri });
  if (info.pkce && args.codeVerifier) body.set('code_verifier', args.codeVerifier);
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
  if (info.tokenAuth === 'basic') {
    headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(p.clientId ?? '')}:${encodeURIComponent(clientSecret)}`).toString('base64')}`;
    // X requires client_id in the body too for confidential clients.
    if (p.type === 'x') body.set('client_id', p.clientId ?? '');
  } else {
    body.set('client_id', p.clientId ?? '');
    body.set('client_secret', clientSecret);
  }
  const tokens = await getJson(ep.token, { method: 'POST', headers, body });
  if (typeof tokens.access_token !== 'string' && typeof tokens.id_token !== 'string') {
    throw new FederationError('PROVIDER_BAD_RESPONSE', 'The provider did not return a token.');
  }
  return tokens;
}

export async function verifyIdToken(p: ProviderRecord, idToken: string, nonce: string): Promise<JWTPayload> {
  const ep = await endpointsFor(p);
  if (!ep.jwks) throw new FederationError('NOT_CONFIGURED', 'No JWKS endpoint for this provider.');
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(idToken, jwksFor(ep.jwks), { audience: p.clientId ?? undefined, clockTolerance: 60 }));
  } catch {
    throw new FederationError('ID_TOKEN_INVALID', 'The sign-in response could not be verified. Please try again.');
  }
  const iss = String(payload.iss ?? '');
  const issOk = ep.issuer instanceof RegExp ? ep.issuer.test(iss) : iss === ep.issuer;
  if (!issOk) throw new FederationError('ID_TOKEN_INVALID', 'The sign-in response came from an unexpected issuer.');
  // Multi-tenant Microsoft: the issuer must belong to the tenant named in the token.
  if (p.type === 'microsoft' && ep.issuer instanceof RegExp && payload.tid && iss !== `https://login.microsoftonline.com/${String(payload.tid)}/v2.0`) {
    throw new FederationError('ID_TOKEN_INVALID', 'The sign-in response has a mismatched tenant.');
  }
  if (payload.nonce !== nonce) throw new FederationError('ID_TOKEN_INVALID', 'The sign-in response does not match this sign-in attempt.');
  return payload;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const truthy = (v: unknown) => v === true || v === 'true';

/** Reads the user's identity from the tokens (and the provider's API where needed). */
export async function readProfile(
  p: ProviderRecord,
  tokens: Record<string, unknown>,
  ctx: { nonce: string; appleUser?: string },
): Promise<FederatedProfile> {
  const info = CATALOG[p.type];
  const accessToken = str(tokens.access_token);
  const bearer = { authorization: `Bearer ${accessToken}` };
  let profile: FederatedProfile;

  if (info.oidc) {
    const idToken = str(tokens.id_token);
    if (!idToken) throw new FederationError('PROVIDER_BAD_RESPONSE', 'The provider did not return an ID token.');
    const c = await verifyIdToken(p, idToken, ctx.nonce);
    profile = {
      subject: p.type === 'microsoft' && c.oid && c.tid ? `${String(c.tid)}:${String(c.oid)}` : String(c.sub),
      email: str(c.email) ?? (p.type === 'microsoft' ? str(c.preferred_username) : undefined),
      // Microsoft only vouches for the email when the optional claim xms_edov (email domain owner verified) is configured.
      emailVerified: p.type === 'microsoft' ? truthy(c.xms_edov) || c.xms_edov === 1 : truthy(c.email_verified),
      name: str(c.name) ?? ([str(c.given_name), str(c.family_name)].filter(Boolean).join(' ') || undefined),
      givenName: str(c.given_name),
      familyName: str(c.family_name),
      avatarUrl: str(c.picture),
    };
    if (p.type === 'oidc' && !profile.email && accessToken) {
      const ep = await endpointsFor(p);
      if (ep.userinfo) {
        const u = await getJson(ep.userinfo, { headers: bearer });
        if (String(u.sub) === String(c.sub)) {
          profile.email = str(u.email);
          profile.emailVerified = truthy(u.email_verified);
          profile.name ??= str(u.name);
        }
      }
    }
    if (p.type === 'apple' && ctx.appleUser) {
      try {
        const u = JSON.parse(ctx.appleUser) as { name?: { firstName?: string; lastName?: string } };
        const n = [u.name?.firstName, u.name?.lastName].filter(Boolean).join(' ');
        if (n) profile.name = n;
        if (u.name?.firstName) profile.givenName = u.name.firstName;
        if (u.name?.lastName) profile.familyName = u.name.lastName;
      } catch {
        /* Apple sends the name only once; ignore if malformed */
      }
    }
  } else {
    if (!accessToken) throw new FederationError('PROVIDER_BAD_RESPONSE', 'The provider did not return an access token.');
    const ep = await endpointsFor(p);
    if (p.type === 'github') {
      const gh = { ...bearer, accept: 'application/vnd.github+json', 'user-agent': 'SampGuard' };
      const u = await getJson(ep.userinfo!, { headers: gh });
      const emails = (await fetch('https://api.github.com/user/emails', { headers: gh, signal: AbortSignal.timeout(TIMEOUT) })
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => [])) as { email: string; primary: boolean; verified: boolean }[];
      const primary = Array.isArray(emails) ? emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified) : undefined;
      profile = { subject: String(u.id), email: primary?.email ?? str(u.email), emailVerified: Boolean(primary), name: str(u.name) ?? str(u.login), avatarUrl: str(u.avatar_url) };
    } else if (p.type === 'facebook') {
      const u = await getJson(ep.userinfo!, { headers: bearer });
      const pic = (u.picture as { data?: { url?: string } } | undefined)?.data?.url;
      profile = { subject: String(u.id), email: str(u.email), emailVerified: false, name: str(u.name), avatarUrl: str(pic) };
    } else if (p.type === 'x') {
      const u = (await getJson(ep.userinfo!, { headers: bearer })).data as Record<string, unknown> | undefined;
      if (!u?.id) throw new FederationError('PROVIDER_BAD_RESPONSE', 'X did not return a user.');
      const confirmed = str(u.confirmed_email);
      profile = { subject: String(u.id), email: confirmed, emailVerified: Boolean(confirmed), name: str(u.name), avatarUrl: str(u.profile_image_url) };
    } else if (p.type === 'zoho') {
      const u = await getJson(ep.userinfo!, { headers: { authorization: `Zoho-oauthtoken ${accessToken}` } });
      profile = {
        subject: String(u.ZUID ?? ''),
        email: str(u.Email),
        emailVerified: false,
        name: str(u.Display_Name) ?? [str(u.First_Name), str(u.Last_Name)].filter(Boolean).join(' '),
        givenName: str(u.First_Name),
        familyName: str(u.Last_Name),
      };
    } else {
      throw new FederationError('NOT_SUPPORTED', 'Unsupported provider type.');
    }
  }

  if (!profile.subject || profile.subject === 'undefined') throw new FederationError('PROVIDER_BAD_RESPONSE', 'The provider did not return a user id.');
  if (profile.email) profile.email = profile.email.toLowerCase();
  if (profile.email && p.settings?.trustEmail) profile.emailVerified = true;
  if (!profile.name) profile.name = profile.email?.split('@')[0];
  return profile;
}
