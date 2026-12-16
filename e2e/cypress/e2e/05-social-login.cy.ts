import { adminGet, adminPatch, adminPost, createApp, data, ensureIdpProvider, expectError } from '../support/api';
import { federated, federatedFrom, federatedSignIn } from '../support/federation';
import { idp } from '../support/idp';
import { begin, type TestApp } from '../support/oidc';
import { uniq, uniqEmail } from '../support/ids';

const KEY = 'e2e-idp';

/** Looks a user up by exact email through the admin API. */
const findUser = (email: string) =>
  adminGet(`/users?q=${encodeURIComponent(email)}`).then((r) => (data<any[]>(r) as any[]).find((u) => u.email === email) as any);

describe('Social / company login (mock OpenID Connect provider)', () => {
  let open: TestApp;

  before(() => {
    ensureIdpProvider(KEY);
    createApp({ accessPolicy: 'open', defaultRole: 'User', name: 'E2E Social App' }).then((a) => (open = a));
  });
  beforeEach(() => {
    idp.reset();
    ensureIdpProvider(KEY); // a previous test may have turned it off
  });

  describe('happy path', () => {
    it('signs a new user up and issues tokens with provider claims', () => {
      const email = uniqEmail('social');
      idp.profile({ sub: uniq('sub'), email, email_verified: true, name: 'Sonia Social', given_name: 'Sonia', family_name: 'Social' });
      federatedSignIn(open, KEY).then((t) => {
        expect(t.claims.email).to.eq(email);
        expect(t.claims.identity_provider).to.eq(KEY);
        expect(t.claims.given_name).to.eq('Sonia');
        expect(t.claims.family_name).to.eq('Social');
        expect(t.claims.amr).to.include('fed');
        expect(t.claims.amr).to.include(`idp:${KEY}`);
        expect(t.access.aud).to.eq(`urn:sampguard:app:${open.clientId}`);
      });
      findUser(email).then((u) => {
        expect(u.status).to.eq('active');
        expect(u.emailVerified).to.eq(true);
        expect(u.identities).to.have.length(1);
        expect(u.identities[0].provider).to.eq(KEY);
      });
    });

    it('SampGuard asks the provider with PKCE S256, state, nonce and the right redirect', () => {
      idp.profile({ sub: uniq('sub'), email: uniqEmail('pkce') });
      federatedSignIn(open, KEY);
      idp.last().then((l) => {
        expect(l.authorize?.code_challenge_method).to.eq('S256');
        expect(l.authorize?.code_challenge).to.have.length.greaterThan(30);
        expect(l.authorize?.state).to.have.length.greaterThan(10);
        expect(l.authorize?.nonce).to.have.length.greaterThan(10);
        expect(l.authorize?.response_type).to.eq('code');
        expect(l.authorize?.scope).to.contain('openid');
        expect(l.authorize?.redirect_uri).to.eq(`${Cypress.config('baseUrl')}/api/v1/federation/callback/${KEY}`);
        expect(l.token?.hasVerifier).to.eq(true);
        expect(l.token?.grant_type).to.eq('authorization_code');
      });
    });

    it('the same provider account signs in again as the same user', () => {
      const sub = uniq('sub');
      const email = uniqEmail('again');
      idp.profile({ sub, email });
      federatedSignIn(open, KEY).then((first) => {
        // The email changes at the provider; the stable subject still finds the user.
        idp.profile({ sub, email: uniqEmail('changed') });
        federatedSignIn(open, KEY).then((second) => {
          expect(second.claims.sub).to.eq(first.claims.sub);
          expect(second.claims.email).to.eq(email);
        });
      });
    });

    it('two different provider accounts become two different users', () => {
      idp.profile({ sub: uniq('a'), email: uniqEmail('a') });
      federatedSignIn(open, KEY).then((a) => {
        idp.profile({ sub: uniq('b'), email: uniqEmail('b') });
        federatedSignIn(open, KEY).then((b) => expect(a.claims.sub).to.not.eq(b.claims.sub));
      });
    });

    it('lowercases the provider email', () => {
      const local = uniq('Mixed');
      idp.profile({ sub: uniq('s'), email: `${local}@E2E.TEST` });
      federatedSignIn(open, KEY).its('claims.email').should('eq', `${local}@e2e.test`.toLowerCase());
    });
  });

  describe('sign-in page', () => {
    it('offers "Continue with" for each enabled method and goes to the provider', () => {
      begin(open).then((b) => {
        cy.getCookies().then((cs) => cs.forEach((c) => cy.setCookie(c.name, c.value, { path: c.path })));
        cy.visit(`/api/v1/interaction/${b.uid}`);
        cy.contains('a, button', 'Continue with Mock IdP').should('be.visible');
        cy.contains('or use email').should('be.visible');
        cy.contains('a, button', 'Continue with Mock IdP').should('have.attr', 'href').and('contain', `/federated/${KEY}`);
      });
    });

    it('lists only the methods the app allows (GET /federation/providers)', () => {
      cy.request(`/api/v1/federation/providers?client_id=${open.clientId}`).then((r) => {
        const list = data<{ providers: { id: string; name: string; enabled: boolean }[] }>(r).providers;
        expect(list.map((p) => p.id)).to.include(KEY);
        expect(list.every((p) => p.enabled)).to.eq(true);
        expect(JSON.stringify(r.body)).not.to.match(/secret|clientSecret/i);
      });
      createApp({ enabledProviders: ['password'] }).then((only) => {
        cy.request(`/api/v1/federation/providers?client_id=${only.clientId}`).then((r) => {
          expect(data<any>(r).providers.map((p: any) => p.id)).not.to.include(KEY);
        });
      });
    });
  });

  describe('things that go wrong at the provider', () => {
    const modes = ['bad_nonce', 'bad_aud', 'bad_iss', 'expired', 'bad_sig', 'no_id_token', 'token_error'] as const;

    it('user cancels at the provider → CANCELLED, no tokens, no user', () => {
      const email = uniqEmail('cancel');
      idp.profile({ sub: uniq('s'), email });
      idp.mode('deny');
      federated(open, KEY).then((r) => {
        expect(r.outcome).to.eq('signin-error');
        expect(r.error).to.eq('CANCELLED');
      });
      findUser(email).should('eq', undefined);
    });

    it('provider reports an error → PROVIDER_ERROR', () => {
      idp.mode('server_error');
      federated(open, KEY).then((r) => {
        expect(r.outcome).to.eq('signin-error');
        expect(r.error).to.eq('PROVIDER_ERROR');
      });
    });

    for (const mode of modes) {
      it(`refuses a provider response with ${mode} and creates no user`, () => {
        const email = uniqEmail(mode.replace('_', ''));
        idp.profile({ sub: uniq('s'), email });
        idp.mode(mode);
        federated(open, KEY).then((r) => {
          expect(r.outcome, `ended at ${r.finalUrl}`).to.eq('signin-error');
          expect(r.error).to.be.a('string').and.not.empty;
          expect(r.message ?? '').not.to.match(/stack|exception|at \w+\.\w+/i);
        });
        findUser(email).should('eq', undefined);
      });
    }

    it('a provider without an email → EMAIL_REQUIRED', () => {
      idp.profile({ sub: uniq('s'), email: null });
      federated(open, KEY).its('error').should('eq', 'EMAIL_REQUIRED');
    });
  });

  describe('state, ticket and CSRF protection', () => {
    const callback = (qs: string) => cy.request({ url: `/api/v1/federation/callback/${KEY}?${qs}`, followRedirect: false, failOnStatusCode: false });
    const errorOf = (res: Cypress.Response<any>) => new URL(String(res.headers.location), Cypress.config('baseUrl') as string).searchParams.get('error');

    it('a callback without state → STATE_MISSING', () => {
      callback('code=abc').then((r) => {
        expect(r.status).to.be.within(301, 303);
        expect(errorOf(r)).to.eq('STATE_MISSING');
      });
    });

    it('a callback with a made-up state → STATE_EXPIRED', () => {
      callback('code=abc&state=made-up-state-value').then((r) => expect(errorOf(r)).to.eq('STATE_EXPIRED'));
    });

    it('a state cannot be used on another provider\'s callback', () => {
      begin(open).then((b) => {
        cy.request({ url: `/api/v1/interaction/${b.uid}/federated/${KEY}`, followRedirect: false }).then((start) => {
          const state = new URL(String(start.headers.location)).searchParams.get('state')!;
          cy.request({ url: `/api/v1/federation/callback/other-provider?code=x&state=${state}`, followRedirect: false, failOnStatusCode: false }).then((r) => {
            expect(errorOf(r)).to.be.oneOf(['STATE_MISMATCH', 'STATE_EXPIRED']);
          });
        });
      });
    });

    it('a state works only once (replay → STATE_EXPIRED)', () => {
      idp.profile({ sub: uniq('s'), email: uniqEmail('replay') });
      begin(open).then((b) => {
        cy.request({ url: `/api/v1/interaction/${b.uid}/federated/${KEY}`, followRedirect: false }).then((start) => {
          cy.request({ url: idp.httpAuthorize(String(start.headers.location)), followRedirect: false }).then((auth) => {
            const back = new URL(String(auth.headers.location));
            cy.request({ url: `${back.pathname}${back.search}`, followRedirect: false });
            callback(back.search.slice(1)).then((again) => expect(errorOf(again)).to.eq('STATE_EXPIRED'));
          });
        });
      });
    });

    it('the one-time ticket is bound to the browser that started the login (login CSRF)', () => {
      idp.profile({ sub: uniq('s'), email: uniqEmail('csrf') });
      begin(open).then((victim) => {
        cy.request({ url: `/api/v1/interaction/${victim.uid}/federated/${KEY}`, followRedirect: false }).then((start) => {
          cy.request({ url: idp.httpAuthorize(String(start.headers.location)), followRedirect: false }).then((auth) => {
            const back = new URL(String(auth.headers.location));
            cy.request({ url: `${back.pathname}${back.search}`, followRedirect: false }).then((cb) => {
              const complete = new URL(String(cb.headers.location), Cypress.config('baseUrl') as string);
              expect(complete.pathname).to.contain('/federated/complete');
              // An attacker's browser (no interaction cookie) tries to finish it.
              cy.clearCookies();
              cy.request({ url: `${complete.pathname}${complete.search}`, followRedirect: false, failOnStatusCode: false }).then((r) => {
                const loc = String(r.headers.location ?? '');
                expect(loc).to.contain('/signin');
                expect(loc).to.match(/error=(INTERACTION_EXPIRED|TICKET_INVALID)/);
              });
            });
          });
        });
      });
    });

    it('a ticket cannot be used twice', () => {
      idp.profile({ sub: uniq('s'), email: uniqEmail('twice') });
      begin(open).then((b) => {
        cy.request({ url: `/api/v1/interaction/${b.uid}/federated/${KEY}`, followRedirect: false }).then((start) => {
          cy.request({ url: idp.httpAuthorize(String(start.headers.location)), followRedirect: false }).then((auth) => {
            const back = new URL(String(auth.headers.location));
            cy.request({ url: `${back.pathname}${back.search}`, followRedirect: false }).then((cb) => {
              const complete = new URL(String(cb.headers.location), Cypress.config('baseUrl') as string);
              const path = `${complete.pathname}${complete.search}`;
              cy.request({ url: path, followRedirect: false }).its('status').should('be.within', 301, 303);
              cy.request({ url: path, followRedirect: false, failOnStatusCode: false }).then((again) => {
                expect(String(again.headers.location)).to.contain('error=TICKET_INVALID');
              });
            });
          });
        });
      });
    });

    it('a garbage ticket is refused', () => {
      begin(open).then((b) => {
        cy.request({ url: `/api/v1/interaction/${b.uid}/federated/complete?t=${'z'.repeat(40)}`, followRedirect: false, failOnStatusCode: false }).then((r) => {
          expect(String(r.headers.location)).to.contain('error=TICKET_INVALID');
        });
      });
    });
  });

  describe('turned off, not allowed, or unknown', () => {
    it('a disabled method cannot be started (PROVIDER_DISABLED)', () => {
      adminPatch(`/providers/${KEY}`, { enabled: false }).then((r) => {
        // May be refused when it is the last method; password is always on in this stack, so it succeeds.
        expect(r.status).to.eq(200);
      });
      federated(open, KEY).then((r) => {
        expect(r.outcome).to.eq('signin-error');
        expect(r.error).to.eq('PROVIDER_DISABLED');
      });
    });

    it('an app that does not offer the method cannot start it', () => {
      createApp({ enabledProviders: ['password'], accessPolicy: 'open' }).then((passwordOnly) => {
        federated(passwordOnly, KEY).its('error').should('eq', 'PROVIDER_DISABLED');
      });
    });

    it('an unknown method key is refused without leaking details', () => {
      federated(open, 'no-such-method').then((r) => {
        expect(r.outcome).to.eq('signin-error');
        expect(r.error).to.eq('PROVIDER_DISABLED');
      });
    });

    it('sign-up through the provider can be switched off (SIGNUP_DISABLED), existing users still work', () => {
      const sub = uniq('s');
      const email = uniqEmail('closed');
      idp.profile({ sub, email });
      federatedSignIn(open, KEY); // exists now
      adminPatch(`/providers/${KEY}`, { allowSignup: false }).its('status').should('eq', 200);
      federatedSignIn(open, KEY).its('claims.email').should('eq', email);
      idp.profile({ sub: uniq('new'), email: uniqEmail('new') });
      federated(open, KEY).its('error').should('eq', 'SIGNUP_DISABLED');
      adminPatch(`/providers/${KEY}`, { allowSignup: true });
    });

    it('/federation/providers for an unknown client returns only generic data', () => {
      cy.request({ url: '/api/v1/federation/providers?client_id=nope-nope', failOnStatusCode: false }).then((r) => {
        expect(r.status).to.be.oneOf([200, 400, 404]);
        expect(JSON.stringify(r.body)).not.to.match(/secret/i);
      });
    });
  });

  describe('provider hint (SampConnect broker)', () => {
    it('kc_idp_hint skips the sign-in page and goes straight to the provider', () => {
      begin(open, { kc_idp_hint: KEY }).then((b) => {
        cy.request({ url: b.location, followRedirect: false }).then((r) => {
          expect(r.status).to.eq(303);
          expect(String(r.headers.location)).to.contain(`/federated/${KEY}`);
        });
      });
    });

    it('idp_hint works the same, and the whole flow completes', () => {
      idp.profile({ sub: uniq('s'), email: uniqEmail('hint') });
      begin(open, { idp_hint: KEY }).then((b) => {
        federatedFrom(open, b, KEY).its('outcome').should('eq', 'code');
      });
    });

    it('an unknown hint falls back to the normal sign-in page', () => {
      begin(open, { kc_idp_hint: 'unknown-provider' }).then((b) => {
        cy.request({ url: b.location, followRedirect: false }).then((r) => expect(String(r.headers.location)).to.contain('/signin?uid='));
      });
    });

    it('a hint for a method the app does not offer falls back too', () => {
      createApp({ enabledProviders: ['password'] }).then((passwordOnly) => {
        begin(passwordOnly, { kc_idp_hint: KEY }).then((b) => {
          cy.request({ url: b.location, followRedirect: false }).then((r) => expect(String(r.headers.location)).to.contain('/signin?uid='));
        });
      });
    });
  });

  describe('configuring the method (admin API)', () => {
    it('refuses to enable a method that is missing its client id or secret (INCOMPLETE)', () => {
      const key = uniq('incomplete').toLowerCase();
      adminPost('/providers', { type: 'oidc', key, displayName: 'Incomplete' }).its('status').should('eq', 201);
      adminPatch(`/providers/${key}`, { enabled: true }).then((r) => {
        expectError(r, 400, 'INCOMPLETE');
        expect(r.body.error.details.missing).to.be.an('array').and.not.empty;
      });
    });

    it('rejects a non-https issuer', () => {
      const key = uniq('http').toLowerCase();
      adminPost('/providers', { type: 'oidc', key, displayName: 'Plain http' }).its('status').should('eq', 201);
      adminPatch(`/providers/${key}`, { settings: { issuer: 'http://insecure.example' } }).its('status').should('eq', 400);
    });

    it('never returns the secret, only hasSecret', () => {
      adminGet('/providers').then((r) => {
        const row = (data<any[]>(r)).find((p) => p.key === KEY);
        expect(row.hasSecret).to.eq(true);
        expect(JSON.stringify(r.body)).not.to.contain(idp.clientSecret());
        expect(row).not.to.have.property('secret');
        expect(row).not.to.have.property('secretEnc');
      });
    });

    it('the test button checks discovery and keys of the mock IdP', () => {
      adminPost(`/providers/${KEY}/test`).then((r) => {
        expect(r.status).to.eq(200);
        expect(data(r).ok).to.eq(true);
        expect(data<any>(r).checks).to.be.an('array').and.not.empty;
      });
    });
  });
});
