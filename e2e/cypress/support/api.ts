import { env, uniq, PASSWORD } from './ids';
import { begin, finishLogin, exchange, postLogin, redirectUriFor, type TestApp } from './oidc';
import { mailbox } from './mail';

/**
 * Helpers that set up test data through the real Admin API — the same calls the
 * console makes. One super admin (BOOTSTRAP_ADMIN_*) signs in once per spec file.
 */
type Json = Record<string, any>;
const unwrap = (body: any): any => (body && typeof body === 'object' && 'data' in body ? body.data : body);

let cached: { token: string; at: number } | undefined;

interface PublicCfg {
  consoleClientId: string;
  scope: string;
}

/** Signs in to the Admin Console client as any admin and returns the access token (cookies are cleared afterwards). */
export function consoleToken(email: string, password: string, scopeOverride?: string): Cypress.Chainable<string> {
  return cy.request('/api/v1/public-config').then((r) => {
    const cfg = unwrap(r.body) as PublicCfg;
    const app: TestApp = { id: '', clientId: cfg.consoleClientId, redirectUri: `${Cypress.config('baseUrl')}/admin/callback` };
    return begin(app, { scope: scopeOverride ?? cfg.scope }).then((b) =>
      postLogin(b.uid, email, password).then((res) => {
        expect(res.status, `console login failed for ${email}: ${JSON.stringify(res.body)}`).to.eq(200);
        return finishLogin(app, unwrap(res.body).redirectTo).then((f) =>
          exchange(app, f.code!, b.verifier).then((tok) => {
            expect(tok.status, `console token: ${JSON.stringify(tok.body)}`).to.eq(200);
            cy.clearCookies(); // do not leave the admin's SSO session behind
            return (tok.body as { access_token: string }).access_token;
          }),
        );
      }),
    );
  });
}

/** The bootstrap super admin's token, cached for ~8 minutes per spec file. */
export function adminToken(): Cypress.Chainable<string> {
  if (cached && Date.now() - cached.at < 8 * 60_000) return cy.wrap(cached.token, { log: false });
  return consoleToken(env('ADMIN_EMAIL'), env('ADMIN_PASSWORD')).then((token) => {
    cached = { token, at: Date.now() };
    return token;
  });
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** Calls the Admin API as the super admin (or as `token`). Never fails on status: tests assert it. */
export function admin(method: Method, path: string, body?: Json, token?: string): Cypress.Chainable<Cypress.Response<any>> {
  const run = (t: string) =>
    cy.request({ method, url: `/api/v1/admin${path}`, body, headers: { authorization: `Bearer ${t}` }, failOnStatusCode: false });
  return token ? run(token) : adminToken().then(run);
}

export const adminGet = (p: string) => admin('GET', p);
export const adminPost = (p: string, b?: Json) => admin('POST', p, b ?? {});
export const adminPatch = (p: string, b: Json) => admin('PATCH', p, b);
export const adminPut = (p: string, b: Json) => admin('PUT', p, b);
export const adminDelete = (p: string) => admin('DELETE', p);

export const data = <T = any>(res: Cypress.Response<any>): T => unwrap(res.body) as T;

/** Expects a standard error body with this HTTP status and code. */
export function expectError(res: Cypress.Response<any>, status: number, code: string): void {
  expect(res.status, `status (body ${JSON.stringify(res.body).slice(0, 300)})`).to.eq(status);
  expect(res.body?.error?.code, 'error.code').to.eq(code);
}

export interface NewApp extends Json {
  name?: string;
  clientId?: string;
  type?: 'web' | 'spa' | 'native' | 'machine';
  accessPolicy?: 'open' | 'restricted';
  defaultRole?: string;
  roles?: string[];
  enabledProviders?: string[];
  status?: 'draft' | 'active' | 'maintenance' | 'retired';
  allowClientCredentials?: boolean;
  redirectUris?: string[];
}

/** Creates (and activates) a test application. Returns what the OIDC helpers need. */
export function createApp(over: NewApp = {}): Cypress.Chainable<TestApp & { accessPolicy: string }> {
  const clientId = over.clientId ?? uniq('e2e-app');
  const redirectUri = redirectUriFor(clientId);
  const { status = 'active', ...rest } = over;
  const body = { name: `E2E ${clientId}`, type: 'web', accessPolicy: 'restricted', roles: ['User', 'Admin'], redirectUris: [redirectUri], ...rest, clientId };
  return adminPost('/applications', body).then((res) => {
    expect(res.status, `create app: ${JSON.stringify(res.body)}`).to.eq(201);
    const d = data<{ application: { id: string; clientId: string }; clientSecret?: string }>(res);
    const app: TestApp & { accessPolicy: string } = { id: d.application.id, clientId: d.application.clientId, clientSecret: d.clientSecret, redirectUri, accessPolicy: String(body.accessPolicy) };
    if (status === 'draft') return cy.wrap(app, { log: false });
    return adminPatch(`/applications/${app.id}`, { status }).then((p) => {
      expect(p.status, `activate app: ${JSON.stringify(p.body)}`).to.eq(200);
      return app;
    });
  });
}

export interface TestUser {
  id: string;
  email: string;
  name: string;
  password: string;
}

/** Invites a user, reads the activation mail and sets the password: an active user who can sign in. */
export function createActiveUser(email: string, opts: { name?: string; apps?: { clientId: string; roles?: string[] }[]; password?: string; consoleRole?: 'admin' | 'viewer' | 'super_admin' | null } = {}): Cypress.Chainable<TestUser> {
  const password = opts.password ?? PASSWORD;
  const name = opts.name ?? 'E2E Person';
  return adminPost('/users', { email, name, apps: opts.apps ?? [], consoleRole: opts.consoleRole ?? undefined }).then((res) => {
    expect(res.status, `invite: ${JSON.stringify(res.body)}`).to.eq(201);
    const id = data<{ id: string }>(res).id;
    return mailbox.waitFor(email, 'account').then((mail) =>
      cy
        .request({ method: 'POST', url: '/api/v1/activation', body: { token: mailbox.activationToken(mail), password }, failOnStatusCode: false })
        .then((a) => {
          expect(a.status, `activation: ${JSON.stringify(a.body)}`).to.be.oneOf([200, 204]);
          return { id, email, name, password };
        }),
    );
  });
}

/** Gives (or changes) a user's access to an app. */
export function grantAccess(userId: string, clientId: string, roles: string[] = ['User'], extra: Json = {}) {
  return adminPut(`/users/${userId}/access/${clientId}`, { roles, status: 'active', ...extra });
}

/** Creates a login method of type `oidc` that points at the mock IdP and enables it. Returns its key. */
export function ensureIdpProvider(key: string, over: Json = {}): Cypress.Chainable<string> {
  const settings = { issuer: env('IDP_ISSUER'), ...(over.settings ?? {}) };
  const fields = {
    displayName: 'Mock IdP',
    clientId: env('IDP_CLIENT_ID'),
    secret: env('IDP_CLIENT_SECRET'),
    allowSignup: true,
    ...over,
    settings,
  };
  return adminGet('/providers').then((list) => {
    const d = data<any>(list);
    const rows: Json[] = Array.isArray(d) ? d : (d?.providers ?? []);
    const exists = rows.some((p) => p.key === key);
    return (exists ? cy.wrap(true) : adminPost('/providers', { type: 'oidc', key, displayName: fields.displayName }).then((r) => {
      expect(r.status, `create provider: ${JSON.stringify(r.body)}`).to.eq(201);
      return true;
    })).then(() =>
      adminPatch(`/providers/${key}`, { ...fields, enabled: true }).then((r) => {
        expect(r.status, `configure provider: ${JSON.stringify(r.body)}`).to.eq(200);
        return key;
      }),
    );
  });
}
