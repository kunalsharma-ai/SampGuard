import { decodeJwt } from './jwt';

/**
 * Drives SampGuard's OIDC authorization-code + PKCE flow with plain HTTP requests
 * (no browser UI). That makes protocol and policy cases fast and exact, and it
 * works on any origin because the PKCE pair is made by a Node task.
 */
export interface TestApp {
  /** Admin API id (Mongo ObjectId as string). */
  id: string;
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
}

export interface Pkce {
  verifier: string;
  challenge: string;
}

export interface Begin extends Pkce {
  uid: string;
  state: string;
  nonce: string;
  /** Where /oidc/auth sent us (the interaction URL). */
  location: string;
  /** HTTP status of /oidc/auth. */
  status: number;
}

export interface Tokens {
  access_token: string;
  id_token?: string;
  refresh_token?: string;
  token_type: string;
  expires_in: number;
  scope?: string;
}

const abs = (loc: string): string => (/^https?:\/\//i.test(loc) ? loc : `${Cypress.config('baseUrl')}${loc}`);
const rand = (n = 12) => Math.random().toString(36).slice(2, 2 + n) + Date.now().toString(36);

export const redirectUriFor = (suffix = 'callback') => `${Cypress.config('baseUrl')}/e2e-rp/${suffix}`;

/** Query string for /oidc/auth. */
export function authorizeQuery(app: Pick<TestApp, 'clientId' | 'redirectUri'>, p: Pkce & { state: string; nonce: string }, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: app.redirectUri,
    response_type: 'code',
    scope: 'openid profile email',
    state: p.state,
    nonce: p.nonce,
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
    ...extra,
  });
  return q.toString();
}

/**
 * Starts an authorization request and returns the interaction uid.
 * Cookies are cleared first so an old SSO session cannot leak between users
 * (pass `keepSession: true` for the SSO tests).
 */
export function begin(app: Pick<TestApp, 'clientId' | 'redirectUri'>, extra: Record<string, string> = {}, opts: { keepSession?: boolean } = {}): Cypress.Chainable<Begin> {
  if (!opts.keepSession) cy.clearCookies();
  return cy.task<Pkce>('pkce', null, { log: false }).then((pkce) => {
    const state = rand();
    const nonce = rand();
    return cy.request({ url: `/oidc/auth?${authorizeQuery(app, { ...pkce, state, nonce }, extra)}`, followRedirect: false, failOnStatusCode: false }).then((res) => {
      const location = String(res.headers.location ?? '');
      const uid = /\/interaction\/([^/?#]+)/.exec(location)?.[1] ?? '';
      return { ...pkce, state, nonce, uid, location, status: res.status };
    });
  });
}

/** Follows redirects by hand until the next URL starts with `stopAt` (the app's redirect_uri). */
export function follow(url: string, stopAt: string, hops = 12): Cypress.Chainable<string> {
  const target = abs(url);
  if (target.startsWith(stopAt)) return cy.wrap(target, { log: false });
  if (hops <= 0) throw new Error(`Too many redirects, last: ${target}`);
  return cy.request({ url: target, followRedirect: false, failOnStatusCode: false }).then((res) => {
    const loc = res.headers.location;
    if (res.status >= 300 && res.status < 400 && loc) return follow(String(loc), stopAt, hops - 1);
    throw new Error(`Expected a redirect to ${stopAt} but got HTTP ${res.status} at ${target}: ${JSON.stringify(res.body).slice(0, 300)}`);
  });
}

/** POST /interaction/:uid/login (returns the raw response — callers assert status / body). */
export function postLogin(uid: string, email: string, password: string, headers: Record<string, string> = {}) {
  return cy.request({ method: 'POST', url: `/api/v1/interaction/${uid}/login`, body: { email, password }, headers, failOnStatusCode: false });
}

/** After a successful login response: follow to the redirect_uri and read code + state. */
export interface Landing {
  code?: string | undefined;
  state?: string | undefined;
  error?: string | undefined;
  error_description?: string | undefined;
  url: string;
}

export function finishLogin(app: Pick<TestApp, 'redirectUri'>, redirectTo: string): Cypress.Chainable<Landing> {
  return follow(redirectTo, app.redirectUri).then((url): Landing => {
    const u = new URL(url);
    return {
      code: u.searchParams.get('code') ?? undefined,
      state: u.searchParams.get('state') ?? undefined,
      error: u.searchParams.get('error') ?? undefined,
      error_description: u.searchParams.get('error_description') ?? undefined,
      url,
    };
  });
}

/** Exchanges an authorization code. Returns the raw response. */
export function exchange(app: TestApp, code: string, verifier: string, extra: Record<string, string> = {}) {
  const form: Record<string, string> = { grant_type: 'authorization_code', code, redirect_uri: app.redirectUri, code_verifier: verifier, ...extra };
  const headers: Record<string, string> = {};
  if (app.clientSecret) headers.authorization = `Basic ${btoa(`${encodeURIComponent(app.clientId)}:${encodeURIComponent(app.clientSecret)}`)}`;
  else form.client_id = app.clientId;
  return cy.request({ method: 'POST', url: '/oidc/token', form: true, body: form, headers, failOnStatusCode: false });
}

/** Token endpoint call with client authentication (refresh, client_credentials, ...). */
export function tokenCall(app: TestApp, form: Record<string, string>) {
  const headers: Record<string, string> = {};
  const body = { ...form };
  if (app.clientSecret) headers.authorization = `Basic ${btoa(`${encodeURIComponent(app.clientId)}:${encodeURIComponent(app.clientSecret)}`)}`;
  else body.client_id = app.clientId;
  return cy.request({ method: 'POST', url: '/oidc/token', form: true, body, headers, failOnStatusCode: false });
}

/** Whole flow in one go: authorize → login → code → tokens. Fails the test if any step fails. */
export function signIn(app: TestApp, email: string, password: string, extra: Record<string, string> = {}): Cypress.Chainable<Tokens & { claims: Record<string, any>; access: Record<string, any>; begin: Begin }> {
  return begin(app, extra).then((b) => {
    expect(b.uid, 'interaction uid').to.not.equal('');
    return postLogin(b.uid, email, password).then((res) => {
      expect(res.status, `login status: ${JSON.stringify(res.body)}`).to.eq(200);
      const redirectTo = (res.body as { data: { redirectTo: string } }).data.redirectTo;
      return finishLogin(app, redirectTo).then((r) => {
        expect(r.error, `authorize error ${r.error_description ?? ''}`).to.eq(undefined);
        expect(r.state).to.eq(b.state);
        return exchange(app, r.code!, b.verifier).then((tok) => {
          expect(tok.status, `token: ${JSON.stringify(tok.body)}`).to.eq(200);
          const t = tok.body as Tokens;
          return {
            ...t,
            claims: t.id_token ? decodeJwt(t.id_token).payload : {},
            access: t.access_token.split('.').length === 3 ? decodeJwt(t.access_token).payload : {},
            begin: b,
          };
        });
      });
    });
  });
}

/** Sign-in that is expected to be refused: returns the login response (status + error code). */
export function signInDenied(app: Pick<TestApp, 'clientId' | 'redirectUri'>, email: string, password: string, extra: Record<string, string> = {}) {
  return begin(app, extra).then((b) => {
    expect(b.uid, 'interaction uid').to.not.equal('');
    return postLogin(b.uid, email, password);
  });
}

export const errorCode = (res: Cypress.Response<any>): string | undefined => (res.body as { error?: { code?: string } })?.error?.code;
