import { decodeJwt } from './jwt';
import { idp } from './idp';
import { begin, exchange, follow, type Begin, type TestApp, type Tokens } from './oidc';

/**
 * Social / company login, driven by HTTP requests against the mock IdP:
 *   SampGuard start → (mock IdP authorize, redirects at once) → SampGuard callback → ticket → authorization code.
 * Same cookie jar throughout, exactly like one browser.
 */
export interface FedResult {
  begin: Begin;
  /** Where the flow ended. */
  outcome: 'code' | 'signin-error' | 'no-access' | 'other';
  /** SampGuard error code from /signin?error=CODE (federation failures). */
  error?: string;
  message?: string;
  /** For `no-access`: the page URL query. */
  noAccess?: URLSearchParams;
  code?: string;
  state?: string;
  finalUrl: string;
}

const abs = (loc: string): string => (/^https?:\/\//i.test(loc) ? loc : `${Cypress.config('baseUrl')}${loc}`);

/** Walks a SampGuard redirect chain and classifies where it ends. */
function settle(app: TestApp, b: Begin, url: string, hops = 12): Cypress.Chainable<FedResult> {
  const target = abs(url);
  const u = new URL(target);
  if (target.startsWith(app.redirectUri)) {
    return cy.wrap({ begin: b, outcome: 'code', code: u.searchParams.get('code') ?? undefined, state: u.searchParams.get('state') ?? undefined, error: u.searchParams.get('error') ?? undefined, finalUrl: target } as FedResult, { log: false });
  }
  if (u.pathname === '/signin') {
    return cy.wrap({ begin: b, outcome: 'signin-error', error: u.searchParams.get('error') ?? undefined, message: u.searchParams.get('message') ?? undefined, finalUrl: target } as FedResult, { log: false });
  }
  if (u.pathname === '/no-access') {
    return cy.wrap({ begin: b, outcome: 'no-access', noAccess: u.searchParams, message: u.searchParams.get('message') ?? undefined, finalUrl: target } as FedResult, { log: false });
  }
  if (hops <= 0) throw new Error(`Too many redirects, last ${target}`);
  return cy.request({ url: target, followRedirect: false, failOnStatusCode: false }).then((res) => {
    const loc = res.headers.location;
    if (res.status >= 300 && res.status < 400 && loc) return settle(app, b, String(loc), hops - 1);
    return cy.wrap({ begin: b, outcome: 'other', finalUrl: target } as FedResult, { log: false });
  });
}

/**
 * Runs the whole federated flow for an already started interaction.
 * Returns where it ended (code / signin-error / no-access) — the caller asserts.
 */
export function federatedFrom(app: TestApp, b: Begin, key: string): Cypress.Chainable<FedResult> {
  return cy.request({ url: `/api/v1/interaction/${b.uid}/federated/${key}`, followRedirect: false, failOnStatusCode: false }).then((start) => {
    const loc = String(start.headers.location ?? '');
    // Refused before leaving SampGuard (disabled provider, hint to unknown provider, …).
    if (!loc.startsWith(idp.issuer())) return settle(app, b, loc || `/signin`);
    // Over plain HTTP: same handler as HTTPS, nothing to trust.
    return cy.request({ url: idp.httpAuthorize(loc), followRedirect: false, failOnStatusCode: false }).then((auth) => {
      const back = String(auth.headers.location ?? '');
      if (!back) throw new Error(`Mock IdP did not redirect (HTTP ${auth.status}): ${JSON.stringify(auth.body)}`);
      return settle(app, b, back);
    });
  });
}

export function federated(app: TestApp, key: string, extra: Record<string, string> = {}): Cypress.Chainable<FedResult> {
  return begin(app, extra).then((b) => federatedFrom(app, b, key));
}

/** Federated sign-in that must succeed; returns decoded tokens. */
export function federatedSignIn(app: TestApp, key: string, extra: Record<string, string> = {}): Cypress.Chainable<Tokens & { claims: Record<string, any>; access: Record<string, any>; begin: Begin }> {
  return federated(app, key, extra).then((r) => {
    expect(r.outcome, `federated flow ended at ${r.finalUrl} (${r.error ?? ''} ${r.message ?? ''})`).to.eq('code');
    expect(r.state).to.eq(r.begin.state);
    return exchange(app, r.code!, r.begin.verifier).then((tok) => {
      expect(tok.status, JSON.stringify(tok.body)).to.eq(200);
      const t = tok.body as Tokens;
      return { ...t, claims: t.id_token ? decodeJwt(t.id_token).payload : {}, access: decodeJwt(t.access_token).payload, begin: r.begin };
    });
  });
}

export { follow };
