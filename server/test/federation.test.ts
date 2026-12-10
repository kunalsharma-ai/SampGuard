/**
 * Upstream login providers (Google, Microsoft, GitHub, Apple, X …).
 * Network calls are replaced by a fake fetch, so these tests check our own
 * logic: URLs we build, what we send, and how we verify what comes back.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SignJWT, exportJWK, exportPKCS8, generateKeyPair, decodeProtectedHeader, jwtVerify, type JWK, type CryptoKey } from 'jose';
import { authorizeUrl, exchangeCode, readProfile, FederationError, type ProviderRecord } from '../src/modules/federation/client.js';
import { CATALOG } from '../src/modules/federation/catalog.js';

let priv: CryptoKey;
let jwk: JWK;

beforeAll(async () => {
  const kp = await generateKeyPair('RS256');
  priv = kp.privateKey;
  jwk = { ...(await exportJWK(kp.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
});

type Route = (url: URL, init: RequestInit) => unknown;
function fakeFetch(routes: Record<string, Route>) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ url: url.toString(), init });
    const key = Object.keys(routes).find((k) => url.toString().startsWith(k));
    if (!key) return new Response('not found', { status: 404 });
    const body = routes[key]!(url, init);
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

const idToken = (claims: Record<string, unknown>, opts: { iss: string; aud: string }) =>
  new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(opts.iss).setAudience(opts.aud).setIssuedAt().setExpirationTime('5m').sign(priv);

const google: ProviderRecord = { key: 'google', type: 'google', clientId: 'g-client', settings: {} };

describe('authorize URL', () => {
  it('Google: code flow with state, nonce, PKCE S256 and exact redirect URI', async () => {
    const u = new URL(await authorizeUrl(google, { redirectUri: 'https://id.example.com/api/v1/federation/callback/google', state: 's1', nonce: 'n1', codeChallenge: 'c1' }));
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      response_type: 'code',
      client_id: 'g-client',
      redirect_uri: 'https://id.example.com/api/v1/federation/callback/google',
      scope: 'openid email profile',
      state: 's1',
      nonce: 'n1',
      code_challenge: 'c1',
      code_challenge_method: 'S256',
    });
  });

  it('Apple asks for form_post; LinkedIn has no PKCE; Zoho uses the chosen data centre', async () => {
    const apple = new URL(await authorizeUrl({ key: 'apple', type: 'apple', clientId: 'com.x.web', settings: {} }, { redirectUri: 'https://x/cb', state: 's', nonce: 'n', codeChallenge: 'c' }));
    expect(apple.searchParams.get('response_mode')).toBe('form_post');
    const li = new URL(await authorizeUrl({ key: 'linkedin', type: 'linkedin', clientId: 'l', settings: {} }, { redirectUri: 'https://x/cb', state: 's', nonce: 'n', codeChallenge: 'c' }));
    expect(li.searchParams.get('code_challenge')).toBeNull();
    const zoho = new URL(await authorizeUrl({ key: 'zoho', type: 'zoho', clientId: 'z', settings: { dataCenter: 'in' } }, { redirectUri: 'https://x/cb', state: 's', nonce: 'n' }));
    expect(zoho.host).toBe('accounts.zoho.in');
  });

  it('refuses a provider without a Client ID', async () => {
    await expect(authorizeUrl({ ...google, clientId: '' }, { redirectUri: 'https://x/cb', state: 's', nonce: 'n' })).rejects.toBeInstanceOf(FederationError);
  });
});

describe('ID token checks (OIDC providers)', () => {
  const jwks = () => ({ keys: [jwk] });

  it('Google: accepts a valid token and reads a verified email', async () => {
    const tok = await idToken({ sub: 'g-123', email: 'Priya@Example.com', email_verified: true, name: 'Priya', nonce: 'n1' }, { iss: 'https://accounts.google.com', aud: 'g-client' });
    fakeFetch({ 'https://www.googleapis.com/oauth2/v3/certs': jwks });
    const p = await readProfile(google, { id_token: tok, access_token: 'at' }, { nonce: 'n1' });
    expect(p).toEqual({ subject: 'g-123', email: 'priya@example.com', emailVerified: true, name: 'Priya', avatarUrl: undefined });
  });

  it('rejects wrong nonce, wrong audience and wrong issuer', async () => {
    fakeFetch({ 'https://www.googleapis.com/oauth2/v3/certs': jwks });
    const good = { sub: 'x', email: 'a@b.co', email_verified: true, nonce: 'n1' };
    const badNonce = await idToken({ ...good, nonce: 'other' }, { iss: 'https://accounts.google.com', aud: 'g-client' });
    const badAud = await idToken(good, { iss: 'https://accounts.google.com', aud: 'someone-else' });
    const badIss = await idToken(good, { iss: 'https://evil.example.com', aud: 'g-client' });
    for (const t of [badNonce, badAud, badIss]) {
      await expect(readProfile(google, { id_token: t }, { nonce: 'n1' })).rejects.toMatchObject({ code: 'ID_TOKEN_INVALID' });
    }
  });

  it('Microsoft multi-tenant: issuer must match the token tenant; email not trusted unless xms_edov', async () => {
    const ms: ProviderRecord = { key: 'microsoft', type: 'microsoft', clientId: 'ms-client', settings: { tenant: 'common' } };
    fakeFetch({ 'https://login.microsoftonline.com/common/discovery/v2.0/keys': jwks });
    const tid = '11111111-2222-3333-4444-555555555555';
    const iss = `https://login.microsoftonline.com/${tid}/v2.0`;
    const ok = await idToken({ sub: 's', oid: 'o1', tid, preferred_username: 'lars@nordic.se', nonce: 'n' }, { iss, aud: 'ms-client' });
    const p = await readProfile(ms, { id_token: ok }, { nonce: 'n' });
    expect(p).toMatchObject({ subject: `${tid}:o1`, email: 'lars@nordic.se', emailVerified: false });

    const verified = await idToken({ sub: 's', oid: 'o1', tid, email: 'lars@nordic.se', xms_edov: true, nonce: 'n' }, { iss, aud: 'ms-client' });
    expect((await readProfile(ms, { id_token: verified }, { nonce: 'n' })).emailVerified).toBe(true);

    const otherTenant = await idToken({ sub: 's', oid: 'o1', tid: '99999999-2222-3333-4444-555555555555', nonce: 'n' }, { iss, aud: 'ms-client' });
    await expect(readProfile(ms, { id_token: otherTenant }, { nonce: 'n' })).rejects.toMatchObject({ code: 'ID_TOKEN_INVALID' });
  });

  it('trustEmail (own company IdP) marks the email verified', async () => {
    const ms: ProviderRecord = { key: 'microsoft', type: 'microsoft', clientId: 'ms-client', settings: { tenant: 'common', trustEmail: true } };
    fakeFetch({ 'https://login.microsoftonline.com/common/discovery/v2.0/keys': jwks });
    const tid = '11111111-2222-3333-4444-555555555555';
    const t = await idToken({ sub: 's', oid: 'o', tid, email: 'a@fr.com', nonce: 'n' }, { iss: `https://login.microsoftonline.com/${tid}/v2.0`, aud: 'ms-client' });
    expect((await readProfile(ms, { id_token: t }, { nonce: 'n' })).emailVerified).toBe(true);
  });
});

describe('OAuth-only providers', () => {
  it('GitHub: uses the primary verified email from /user/emails', async () => {
    const calls = fakeFetch({
      'https://api.github.com/user/emails': () => [
        { email: 'old@x.com', primary: false, verified: true },
        { email: 'dev@patel.dev', primary: true, verified: true },
      ],
      'https://api.github.com/user': () => ({ id: 42, login: 'devp', name: null, avatar_url: 'https://avatars/x' }),
    });
    const p = await readProfile({ key: 'github', type: 'github', clientId: 'gh', settings: {} }, { access_token: 'gho_x' }, { nonce: 'n' });
    expect(p).toEqual({ subject: '42', email: 'dev@patel.dev', emailVerified: true, name: 'devp', avatarUrl: 'https://avatars/x' });
    expect(calls[0]!.init.headers).toMatchObject({ authorization: 'Bearer gho_x', 'user-agent': 'SampGuard' });
  });

  it('Facebook email is not treated as verified', async () => {
    fakeFetch({ 'https://graph.facebook.com/v21.0/me': () => ({ id: '7', name: 'Sam', email: 'sam@x.com' }) });
    const p = await readProfile({ key: 'facebook', type: 'facebook', clientId: 'f', settings: {} }, { access_token: 't' }, { nonce: 'n' });
    expect(p).toMatchObject({ subject: '7', email: 'sam@x.com', emailVerified: false });
  });

  it('X without an email returns no email (sign-in will ask for another method)', async () => {
    fakeFetch({ 'https://api.x.com/2/users/me': () => ({ data: { id: '9', name: 'Riya' } }) });
    const p = await readProfile({ key: 'x', type: 'x', clientId: 'x', settings: {} }, { access_token: 't' }, { nonce: 'n' });
    expect(p).toMatchObject({ subject: '9', email: undefined, emailVerified: false });
  });
});

describe('token exchange', () => {
  it('sends code, exact redirect URI and the PKCE verifier; client_secret_post for Google', async () => {
    const calls = fakeFetch({ 'https://oauth2.googleapis.com/token': () => ({ access_token: 'at', id_token: 'it' }) });
    await exchangeCode(google, 'g-secret', { code: 'c1', redirectUri: 'https://id.example.com/cb/google', codeVerifier: 'v1' });
    const body = new URLSearchParams(String(calls[0]!.init.body));
    expect(Object.fromEntries(body)).toEqual({ grant_type: 'authorization_code', code: 'c1', redirect_uri: 'https://id.example.com/cb/google', code_verifier: 'v1', client_id: 'g-client', client_secret: 'g-secret' });
  });

  it('X uses HTTP Basic client authentication', async () => {
    const calls = fakeFetch({ 'https://api.x.com/2/oauth2/token': () => ({ access_token: 'at' }) });
    await exchangeCode({ key: 'x', type: 'x', clientId: 'xid', settings: {} }, 'xsecret', { code: 'c', redirectUri: 'https://r', codeVerifier: 'v' });
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('xid:xsecret').toString('base64')}`);
    expect(new URLSearchParams(String(calls[0]!.init.body)).get('client_secret')).toBeNull();
  });

  it('Apple: the client secret is a fresh ES256 JWT signed with the .p8 key', async () => {
    const kp = await generateKeyPair('ES256', { extractable: true });
    const pem = await exportPKCS8(kp.privateKey);
    const calls = fakeFetch({ 'https://appleid.apple.com/auth/token': () => ({ access_token: 'at', id_token: 'it' }) });
    await exchangeCode({ key: 'apple', type: 'apple', clientId: 'com.sampledge.web', settings: { teamId: 'TEAM123456', keyId: 'KEY1234567' } }, pem, { code: 'c', redirectUri: 'https://r' });
    const secret = new URLSearchParams(String(calls[0]!.init.body)).get('client_secret')!;
    expect(decodeProtectedHeader(secret)).toMatchObject({ alg: 'ES256', kid: 'KEY1234567' });
    const { payload } = await jwtVerify(secret, kp.publicKey, { issuer: 'TEAM123456', audience: 'https://appleid.apple.com', subject: 'com.sampledge.web' });
    expect(payload.exp! - payload.iat!).toBeLessThanOrEqual(300);
  });

  it('surfaces provider errors without leaking secrets', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'Bad code' }), { status: 400 }));
    await expect(exchangeCode(google, 'g-secret', { code: 'c', redirectUri: 'https://r' })).rejects.toMatchObject({ code: 'PROVIDER_ERROR' });
    await expect(exchangeCode(google, 'g-secret', { code: 'c', redirectUri: 'https://r' })).rejects.not.toThrow(/g-secret/);
  });
});

describe('catalog', () => {
  it('every provider type lists what an admin must fill in', () => {
    for (const [type, info] of Object.entries(CATALOG)) {
      if (type === 'password') continue;
      expect(info.needs).toContain('clientId');
      expect(info.needs).toContain('secret');
    }
  });
});

describe('sign-in broker helpers (SampConnect)', async () => {
  const { pickHint, providerList, identityProviderFromAmr, amrForProvider } = await import('../src/modules/federation/broker.js');
  const offered = [
    { key: 'password', type: 'password', displayName: 'Email & password' },
    { key: 'google', type: 'google', displayName: 'Google' },
    { key: 'acme-sso', type: 'oidc', displayName: 'Acme ID' },
    { key: 'x', type: 'x', displayName: 'X' },
  ];

  it('accepts kc_idp_hint and idp_hint only for offered social providers', () => {
    expect(pickHint({ kc_idp_hint: 'Google' }, offered)).toBe('google');
    expect(pickHint({ idp_hint: 'acme-sso' }, offered)).toBe('acme-sso');
    expect(pickHint({ kc_idp_hint: 'password' }, offered)).toBeUndefined();
    expect(pickHint({ kc_idp_hint: 'facebook' }, offered)).toBeUndefined();
    expect(pickHint({}, offered)).toBeUndefined();
  });

  it('lists providers in SampConnect shape, in order, without email & password or secrets', () => {
    const out = providerList(offered);
    expect(out).toEqual({
      providers: [
        { id: 'google', name: 'Google', enabled: true, display_order: 1, icon: 'google' },
        { id: 'acme-sso', name: 'Acme ID', enabled: true, display_order: 2 },
        { id: 'x', name: 'X', enabled: true, display_order: 3, icon: 'x' },
      ],
    });
  });

  it('round-trips the provider through amr', () => {
    expect(identityProviderFromAmr(amrForProvider('linkedin'))).toBe('linkedin');
    expect(identityProviderFromAmr(['pwd'])).toBeUndefined();
    expect(identityProviderFromAmr(undefined)).toBeUndefined();
  });
});
