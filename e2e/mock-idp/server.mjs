// Mock OpenID Connect provider for SampGuard's e2e tests.
//
// It plays "Google / a company IdP". SampGuard talks to it over HTTPS (it refuses
// non-https issuers); tests drive it over plain HTTP (control API) so they never
// need to trust its certificate.
//
//   https :9443   /.well-known/openid-configuration  /jwks  /authorize  /token
//   http  :9080   the same endpoints (for tests) + /__control/*
//
// No dependencies: Node built-ins only. For tests only — never run this anywhere real.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ISSUER = (process.env.IDP_ISSUER ?? 'https://mock-idp:9443').replace(/\/+$/, '');
const CLIENT_ID = process.env.IDP_CLIENT_ID ?? 'e2e-idp-client';
const CLIENT_SECRET = process.env.IDP_CLIENT_SECRET ?? 'e2e-idp-secret';
const CERT = process.env.IDP_CERT ?? '/certs/idp.crt';
const KEY = process.env.IDP_KEY ?? '/certs/idp.key';
const HTTPS_PORT = Number(process.env.IDP_HTTPS_PORT ?? 9443);
const HTTP_PORT = Number(process.env.IDP_HTTP_PORT ?? 9080);

const b64 = (b) => Buffer.from(b).toString('base64url');
const rsa = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const good = rsa();
const rogue = rsa(); // for the "bad signature" case: same kid, different key
const jwk = { ...good.publicKey.export({ format: 'jwk' }), kid: 'e2e-1', alg: 'RS256', use: 'sig' };

const DEFAULT_PROFILE = {
  sub: 'idp-user-1',
  email: 'social.user@e2e.test',
  email_verified: true,
  name: 'Social User',
  given_name: 'Social',
  family_name: 'User',
  picture: 'https://example.com/avatar.png',
};

const state = {
  profile: { ...DEFAULT_PROFILE },
  mode: 'approve',
  codes: new Map(), // code -> { nonce, challenge, redirectUri, profile, mode }
  lastAuthorize: null,
  lastToken: null,
};
const reset = () => {
  state.profile = { ...DEFAULT_PROFILE };
  state.mode = 'approve';
  state.codes.clear();
  state.lastAuthorize = null;
  state.lastToken = null;
};

function signJwt(payload, privateKey, kid = 'e2e-1') {
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const body = b64(JSON.stringify(payload));
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKey);
  return `${head}.${body}.${b64(sig)}`;
}

function idToken(entry, mode) {
  const now = Math.floor(Date.now() / 1000);
  const p = entry.profile;
  const claims = {
    iss: mode === 'bad_iss' ? 'https://evil.example' : ISSUER,
    aud: mode === 'bad_aud' ? 'someone-else' : CLIENT_ID,
    sub: p.sub,
    iat: now,
    exp: mode === 'expired' ? now - 3600 : now + 300,
    nonce: mode === 'bad_nonce' ? 'not-the-nonce' : entry.nonce,
    ...Object.fromEntries(Object.entries(p).filter(([k, v]) => k !== 'sub' && v !== undefined && v !== null)),
  };
  return signJwt(claims, mode === 'bad_sig' ? rogue.privateKey : good.privateKey);
}

const send = (res, status, body, headers = {}) => {
  const isJson = typeof body !== 'string';
  res.writeHead(status, { 'content-type': isJson ? 'application/json' : 'text/plain', 'cache-control': 'no-store', ...headers });
  res.end(isJson ? JSON.stringify(body) : body);
};
const readBody = (req) =>
  new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
  });

function discovery() {
  return {
    issuer: ISSUER,
    authorization_endpoint: `${ISSUER}/authorize`,
    token_endpoint: `${ISSUER}/token`,
    jwks_uri: `${ISSUER}/jwks`,
    response_types_supported: ['code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
    scopes_supported: ['openid', 'email', 'profile'],
  };
}

function authorize(url, res) {
  const q = url.searchParams;
  const redirectUri = q.get('redirect_uri') ?? '';
  const record = Object.fromEntries(q.entries());
  state.lastAuthorize = record;

  const fail = (status, error) => send(res, status, { error, error_description: `mock-idp: ${error}` });
  if (q.get('client_id') !== CLIENT_ID) return fail(400, 'unauthorized_client');
  if (!/^https?:\/\/[^/]+\/api\/v1\/federation\/callback\/[a-z0-9-]+$/.test(redirectUri)) return fail(400, 'invalid_redirect_uri');
  if (q.get('response_type') !== 'code') return fail(400, 'unsupported_response_type');
  // SampGuard must always send these (this is what the tests prove).
  if (q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge')) return fail(400, 'invalid_request');
  if (!q.get('state') || !q.get('nonce')) return fail(400, 'invalid_request');
  if (!(q.get('scope') ?? '').split(' ').includes('openid')) return fail(400, 'invalid_scope');

  const back = new URL(redirectUri);
  back.searchParams.set('state', q.get('state'));
  if (state.mode === 'deny') {
    back.searchParams.set('error', 'access_denied');
  } else if (state.mode === 'server_error') {
    back.searchParams.set('error', 'server_error');
  } else {
    const code = crypto.randomBytes(24).toString('base64url');
    state.codes.set(code, {
      nonce: q.get('nonce'),
      challenge: q.get('code_challenge'),
      redirectUri,
      profile: { ...state.profile },
      mode: state.mode,
    });
    back.searchParams.set('code', code);
  }
  res.writeHead(302, { location: back.toString(), 'cache-control': 'no-store' });
  res.end();
}

async function token(req, res) {
  const raw = await readBody(req);
  const form = new URLSearchParams(raw);
  let id = form.get('client_id');
  let secret = form.get('client_secret');
  const basic = /^Basic (.+)$/i.exec(req.headers.authorization ?? '');
  if (basic) {
    const [u, s] = Buffer.from(basic[1], 'base64').toString().split(':');
    id = decodeURIComponent(u ?? '');
    secret = decodeURIComponent(s ?? '');
  }
  state.lastToken = { grant_type: form.get('grant_type'), auth: basic ? 'basic' : 'post', hasVerifier: Boolean(form.get('code_verifier')), redirect_uri: form.get('redirect_uri') };
  if (id !== CLIENT_ID || secret !== CLIENT_SECRET) return send(res, 401, { error: 'invalid_client' });
  if (form.get('grant_type') !== 'authorization_code') return send(res, 400, { error: 'unsupported_grant_type' });

  const entry = state.codes.get(form.get('code') ?? '');
  state.codes.delete(form.get('code') ?? ''); // single use
  if (!entry) return send(res, 400, { error: 'invalid_grant' });
  if (entry.redirectUri !== form.get('redirect_uri')) return send(res, 400, { error: 'invalid_grant', error_description: 'redirect_uri mismatch' });
  const verifier = form.get('code_verifier') ?? '';
  if (crypto.createHash('sha256').update(verifier).digest('base64url') !== entry.challenge) return send(res, 400, { error: 'invalid_grant', error_description: 'PKCE failed' });

  if (entry.mode === 'token_error') return send(res, 500, { error: 'server_error' });
  const out = { access_token: crypto.randomBytes(16).toString('hex'), token_type: 'Bearer', expires_in: 300, scope: 'openid email profile' };
  if (entry.mode !== 'no_id_token') out.id_token = idToken(entry, entry.mode);
  return send(res, 200, out);
}

async function control(req, res, url) {
  const body = req.method === 'POST' ? await readBody(req) : '';
  const json = body ? JSON.parse(body) : {};
  switch (`${req.method} ${url.pathname}`) {
    case 'POST /__control/reset':
      reset();
      return send(res, 200, { ok: true });
    case 'POST /__control/profile':
      state.profile = { ...DEFAULT_PROFILE, ...json };
      return send(res, 200, { ok: true, profile: state.profile });
    case 'POST /__control/mode':
      state.mode = String(json.mode ?? 'approve');
      return send(res, 200, { ok: true, mode: state.mode });
    case 'GET /__control/last':
      return send(res, 200, { authorize: state.lastAuthorize, token: state.lastToken, mode: state.mode });
    case 'GET /__control/health':
      return send(res, 200, { ok: true, issuer: ISSUER, clientId: CLIENT_ID });
    default:
      return send(res, 404, { error: 'not_found' });
  }
}

async function handler(req, res) {
  try {
    const url = new URL(req.url ?? '/', ISSUER);
    if (url.pathname.startsWith('/__control/')) {
      if (req.socket.encrypted) return send(res, 404, { error: 'not_found' }); // control is HTTP-only
      return await control(req, res, url);
    }
    if (req.method === 'GET' && url.pathname === '/.well-known/openid-configuration') return send(res, 200, discovery());
    if (req.method === 'GET' && url.pathname === '/jwks') return send(res, 200, { keys: [jwk] });
    if (req.method === 'GET' && url.pathname === '/authorize') return authorize(url, res);
    if (req.method === 'POST' && url.pathname === '/token') return await token(req, res);
    return send(res, 404, { error: 'not_found' });
  } catch (err) {
    return send(res, 500, { error: 'mock_idp_error', message: String(err?.message ?? err) });
  }
}

http.createServer(handler).listen(HTTP_PORT, () => console.log(`mock-idp http  :${HTTP_PORT}`));
if (fs.existsSync(CERT) && fs.existsSync(KEY)) {
  https.createServer({ cert: fs.readFileSync(CERT), key: fs.readFileSync(KEY) }, handler).listen(HTTPS_PORT, () => console.log(`mock-idp https :${HTTPS_PORT} issuer=${ISSUER}`));
} else {
  console.warn(`mock-idp: no certificate at ${CERT} — HTTPS disabled (SampGuard needs it)`);
}
