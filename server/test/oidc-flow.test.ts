/**
 * End-to-end OIDC test against the REAL provider configuration (createProvider)
 * with an in-memory storage adapter instead of MongoDB:
 * Authorization Code + PKCE → JWT access token with entitlement claims →
 * refresh rotation → revoked access blocks refresh; wrong secret and missing
 * PKCE are rejected.  (FR-AUTH-01/02/04/05/12, FR-ENT-04, AGENTS §4)
 */
import { beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createHash, randomBytes } from 'node:crypto';
import { createLocalJWKSet, decodeProtectedHeader, exportJWK, generateKeyPair, jwtVerify, type JWK } from 'jose';
import type { Adapter, AdapterPayload, FindAccount } from 'oidc-provider';
import type Provider from 'oidc-provider';
import { createProvider } from '../src/oidc/provider.js';
import { toClientMetadata } from '../src/oidc/clients.js';
import { buildGrant } from '../src/modules/interaction/grant.js';
import { resourceFor } from '../src/oidc/built-in-clients.js';
import { sha256 } from '../src/lib/crypto.js';
import { amrForProvider, identityProviderFromAmr, pickHint } from '../src/modules/federation/broker.js';
import type { ApplicationFields } from '../src/models/application.js';

const ISSUER = 'http://localhost/oidc';
const CLIENT_ID = 'sampforce';
const SECRET = 'test-client-secret-value-0123456789';
const REDIRECT = 'https://sampforce.example.com/auth/callback';

const store = new Map<string, AdapterPayload>();
class MemoryAdapter implements Adapter {
  constructor(private name: string) {}
  key(id: string) {
    return `${this.name}:${id}`;
  }
  async upsert(id: string, payload: AdapterPayload) {
    store.set(this.key(id), payload);
  }
  async find(id: string) {
    if (this.name === 'Client') {
      if (id !== CLIENT_ID) return undefined;
      return toClientMetadata({
        name: 'SampForce',
        clientId: CLIENT_ID,
        type: 'web',
        status: 'active',
        redirectUris: [REDIRECT],
        postLogoutRedirectUris: [],
        roles: ['User', 'Admin'],
        allowClientCredentials: false,
        secretHash: sha256(SECRET),
      } as unknown as ApplicationFields & { secretHash: string }) as AdapterPayload;
    }
    return store.get(this.key(id));
  }
  async findByUid(uid: string) {
    for (const [k, v] of store) if (k.startsWith(`${this.name}:`) && v.uid === uid) return v;
    return undefined;
  }
  async findByUserCode() {
    return undefined;
  }
  async consume(id: string) {
    const v = store.get(this.key(id));
    if (v) v.consumed = Math.floor(Date.now() / 1000);
  }
  async destroy(id: string) {
    store.delete(this.key(id));
  }
  async revokeByGrantId(grantId: string) {
    for (const [k, v] of store) if (v.grantId === grantId) store.delete(k);
  }
}

// Fake directory: one user with an entitlement to sampforce.
const account = { id: '65f000000000000000000001', active: true, entitled: true };
const findAccount: FindAccount = async (ctx, sub) => {
  if (sub !== account.id || !account.active || !account.entitled) return undefined;
  // Same lookup as src/oidc/account.ts: which provider signed this person in.
  const e = ctx.oidc?.entities as { AuthorizationCode?: { amr?: string[] }; RefreshToken?: { amr?: string[] }; Session?: { amr?: string[] } } | undefined;
  const identity_provider = identityProviderFromAmr(e?.AuthorizationCode?.amr ?? e?.RefreshToken?.amr ?? e?.Session?.amr);
  return {
    accountId: sub,
    claims: async () => ({ sub, email: 'user@example.com', email_verified: true, name: 'Test User', given_name: 'Test', family_name: 'User', identity_provider, app_roles: ['Admin'] }),
  };
};

let provider: Provider;
let app: express.Express;
let publicJwks: ReturnType<typeof createLocalJWKSet>;

const b64url = (b: Buffer) => b.toString('base64url');
function pkce() {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}
const basic = (id: string, secret: string) => `Basic ${Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString('base64')}`;

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
  const priv = { ...(await exportJWK(privateKey)), kid: 'k1', alg: 'RS256', use: 'sig' } as JWK;
  publicJwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }] });

  provider = createProvider({
    issuer: ISSUER,
    jwks: [priv],
    cookieKeys: ['test-cookie-key-0123456789abcdef'],
    adapter: MemoryAdapter,
    findAccount,
    accessTokenClaims: async () => ({ workspace_id: 'ws1', app_roles: ['Admin'] }),
    production: false,
  });

  app = express();
  app.use('/oidc', provider.callback());
  // Test interaction: logs the fake user in and grants what was requested.
  app.get('/api/v1/interaction/:uid', async (req, res, next) => {
    try {
      const details = await provider.interactionDetails(req, res);
      const grantId = await buildGrant(provider, details, account.id);
      // Stands in for a social sign-in when a provider hint is sent (real route: /federated/:key → provider → /federated/complete).
      const hint = pickHint(details.params, [{ key: 'google', type: 'google' }]);
      const login = hint ? { accountId: account.id, amr: amrForProvider(hint) } : { accountId: account.id };
      await provider.interactionFinished(req, res, { login, consent: { grantId } }, { mergeWithLastSubmission: false });
    } catch (e) {
      next(e);
    }
  });
});

async function authorize(agent: ReturnType<typeof request.agent>, extra: Record<string, string> = {}) {
  const { verifier, challenge } = pkce();
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT,
    scope: 'openid email profile entitlements access',
    state: 'st',
    nonce: 'nn',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...extra,
  });
  const r1 = await agent.get(`/oidc/auth?${params}`);
  expect(r1.status).toBe(303);
  const interaction = new URL(r1.headers.location!, 'http://localhost').pathname;
  expect(interaction).toMatch(/^\/api\/v1\/interaction\//);
  const r2 = await agent.get(interaction);
  expect([302, 303]).toContain(r2.status);
  const r3 = await agent.get(new URL(r2.headers.location!).pathname);
  expect(r3.status).toBe(303);
  const cb = new URL(r3.headers.location!);
  expect(`${cb.origin}${cb.pathname}`).toBe(REDIRECT);
  expect(cb.searchParams.get('state')).toBe('st');
  return { code: cb.searchParams.get('code')!, verifier };
}

describe('OIDC provider configuration', () => {
  it('publishes discovery with code flow + PKCE S256 only', async () => {
    const res = await request(app).get('/oidc/.well-known/openid-configuration');
    expect(res.status).toBe(200);
    expect(res.body.issuer).toBe(ISSUER);
    expect(res.body.response_types_supported).toEqual(['code']);
    expect(res.body.code_challenge_methods_supported).toEqual(['S256']);
    expect(res.body.grant_types_supported).toEqual(expect.arrayContaining(['authorization_code', 'refresh_token', 'client_credentials']));
    expect(res.body.grant_types_supported).not.toContain('implicit');
    expect(res.body.grant_types_supported).not.toContain('password');
    expect(res.body.id_token_signing_alg_values_supported).toEqual(['RS256']);
    expect(res.body.end_session_endpoint).toBeDefined();
    expect(res.body.introspection_endpoint).toBeDefined();
    expect(res.body.revocation_endpoint).toBeDefined();
  });

  it('JWKS exposes public keys only', async () => {
    const res = await request(app).get('/oidc/jwks');
    expect(res.status).toBe(200);
    expect(res.body.keys).toHaveLength(1);
    for (const p of ['d', 'p', 'q', 'dp', 'dq', 'qi']) expect(res.body.keys[0]).not.toHaveProperty(p);
  });

  it('rejects an authorization request without PKCE', async () => {
    const res = await request(app).get(
      `/oidc/auth?${new URLSearchParams({ client_id: CLIENT_ID, response_type: 'code', redirect_uri: REDIRECT, scope: 'openid' })}`,
    );
    expect(res.status).toBe(303);
    expect(res.headers.location).toContain('error=invalid_request');
  });

  it('rejects an unregistered redirect URI', async () => {
    const { challenge } = pkce();
    const res = await request(app).get(
      `/oidc/auth?${new URLSearchParams({ client_id: CLIENT_ID, response_type: 'code', redirect_uri: 'https://evil.example.com/cb', scope: 'openid', code_challenge: challenge, code_challenge_method: 'S256' })}`,
    );
    expect(res.status).toBe(400);
    expect(res.text).toContain('redirect_uri');
  });
});

describe('Authorization Code + PKCE end to end', () => {
  it('issues ID token, JWT access token with entitlement claims and refresh token; rotates refresh; enforces revocation', async () => {
    const agent = request.agent(app);
    const { code, verifier } = await authorize(agent);

    // Wrong client secret is rejected (hashed-secret comparison).
    const bad = await request(app)
      .post('/oidc/token')
      .set('Authorization', basic(CLIENT_ID, 'wrong-secret'))
      .type('form')
      .send({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier });
    expect(bad.status).toBe(401);
    expect(bad.body.error).toBe('invalid_client');

    // The code was not consumed by the failed client auth; exchange it properly.
    const tok = await request(app)
      .post('/oidc/token')
      .set('Authorization', basic(CLIENT_ID, SECRET))
      .type('form')
      .send({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier });
    expect(tok.status).toBe(200);
    expect(tok.body.token_type).toBe('Bearer');
    expect(tok.body.refresh_token).toBeTruthy();

    const id = await jwtVerify(tok.body.id_token, publicJwks, { issuer: ISSUER, audience: CLIENT_ID });
    expect(id.payload.nonce).toBe('nn');
    expect(id.payload.sub).toBe(account.id);

    expect(decodeProtectedHeader(tok.body.access_token).typ).toBe('at+jwt');
    const at = await jwtVerify(tok.body.access_token, publicJwks, { issuer: ISSUER, audience: resourceFor(CLIENT_ID) });
    expect(String(at.payload.scope).split(' ')).toContain('access');
    expect(at.payload.workspace_id).toBe('ws1');
    expect(at.payload.app_roles).toEqual(['Admin']);

    // Refresh rotates the refresh token.
    const r1 = await request(app)
      .post('/oidc/token')
      .set('Authorization', basic(CLIENT_ID, SECRET))
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: tok.body.refresh_token });
    expect(r1.status).toBe(200);
    expect(r1.body.refresh_token).toBeTruthy();
    expect(r1.body.refresh_token).not.toBe(tok.body.refresh_token);

    // Reusing the old refresh token fails.
    const reuse = await request(app)
      .post('/oidc/token')
      .set('Authorization', basic(CLIENT_ID, SECRET))
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: tok.body.refresh_token });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error).toBe('invalid_grant');

    // Access revoked → refresh no longer works (FR-ENT-04).
    account.entitled = false;
    const denied = await request(app)
      .post('/oidc/token')
      .set('Authorization', basic(CLIENT_ID, SECRET))
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: r1.body.refresh_token });
    expect(denied.status).toBe(400);
    expect(denied.body.error).toBe('invalid_grant');
    account.entitled = true;
  });

  it('rejects a wrong PKCE verifier', async () => {
    const agent = request.agent(app);
    const { code } = await authorize(agent);
    const res = await request(app)
      .post('/oidc/token')
      .set('Authorization', basic(CLIENT_ID, SECRET))
      .type('form')
      .send({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: b64url(randomBytes(32)) });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('invalid_grant');
  });
});

describe('Sign-in broker (SampConnect)', () => {
  it('passes kc_idp_hint through and puts identity_provider in the ID token, also after refresh', async () => {
    const agent = request.agent(app);
    const { code, verifier } = await authorize(agent, { kc_idp_hint: 'google' });
    const tok = await request(app)
      .post('/oidc/token')
      .set('Authorization', basic(CLIENT_ID, SECRET))
      .type('form')
      .send({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier });
    expect(tok.status).toBe(200);
    const id = await jwtVerify(tok.body.id_token, publicJwks, { issuer: ISSUER, audience: CLIENT_ID });
    expect(id.payload.identity_provider).toBe('google');
    expect(id.payload.given_name).toBe('Test');
    expect(id.payload.family_name).toBe('User');

    const r = await request(app)
      .post('/oidc/token')
      .set('Authorization', basic(CLIENT_ID, SECRET))
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: tok.body.refresh_token });
    expect(r.status).toBe(200);
    const id2 = await jwtVerify(r.body.id_token, publicJwks, { issuer: ISSUER, audience: CLIENT_ID });
    expect(id2.payload.identity_provider).toBe('google');
  });

  it('leaves identity_provider out for email & password sign-in', async () => {
    const agent = request.agent(app);
    const { code, verifier } = await authorize(agent);
    const tok = await request(app)
      .post('/oidc/token')
      .set('Authorization', basic(CLIENT_ID, SECRET))
      .type('form')
      .send({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier });
    const id = await jwtVerify(tok.body.id_token, publicJwks, { issuer: ISSUER, audience: CLIENT_ID });
    expect(id.payload.identity_provider).toBeUndefined();
  });
});
