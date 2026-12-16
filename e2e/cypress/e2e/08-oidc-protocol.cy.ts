import { createActiveUser, createApp } from '../support/api';
import { decodeJwt } from '../support/jwt';
import { authorizeQuery, begin, errorCode, exchange, finishLogin, follow, postLogin, redirectUriFor, signIn, tokenCall, type TestApp } from '../support/oidc';
import { PASSWORD, uniqEmail } from '../support/ids';

const SCOPE = 'openid profile email entitlements offline_access';
const authorize = (qs: string) => cy.request({ url: `/oidc/auth?${qs}`, followRedirect: false, failOnStatusCode: false });

describe('OpenID Connect protocol rules', () => {
  let app: TestApp;
  let email: string;

  before(() => {
    email = uniqEmail('oidc');
    createApp({ accessPolicy: 'open', defaultRole: 'User', postLogoutRedirectUris: [`${Cypress.config('baseUrl')}/e2e-rp/logged-out`] }).then((a) => {
      app = a;
      createActiveUser(email);
    });
  });

  describe('authorization request', () => {
    const pkce = () => cy.task<{ verifier: string; challenge: string }>('pkce');

    it('refuses a redirect_uri that is not registered, without redirecting to it', () => {
      pkce().then((p) => {
        const qs = authorizeQuery({ clientId: app.clientId, redirectUri: 'https://evil.example/steal' }, { ...p, state: 's', nonce: 'n' });
        authorize(qs).then((r) => {
          expect(r.status).to.eq(400);
          expect(String(r.headers.location ?? '')).not.to.contain('evil.example');
        });
      });
    });

    it('does not accept a prefix, sub-path or look-alike of a registered redirect_uri', () => {
      pkce().then((p) => {
        for (const uri of [`${app.redirectUri}/extra`, `${app.redirectUri}?x=1`, `${app.redirectUri}.evil.example`, app.redirectUri.replace('http://', 'https://'), app.redirectUri.toUpperCase()]) {
          authorize(authorizeQuery({ clientId: app.clientId, redirectUri: uri }, { ...p, state: 's', nonce: 'n' })).then((r) => {
            expect(r.status, uri).to.eq(400);
          });
        }
      });
    });

    it('refuses an unknown client_id', () => {
      pkce().then((p) => authorize(authorizeQuery({ clientId: 'no-such-client', redirectUri: app.redirectUri }, { ...p, state: 's', nonce: 'n' })).its('status').should('eq', 400));
    });

    it('requires PKCE: no code_challenge → error back to the app', () => {
      const q = new URLSearchParams({ client_id: app.clientId, redirect_uri: app.redirectUri, response_type: 'code', scope: 'openid', state: 's' });
      authorize(q.toString()).then((r) => {
        expect(String(r.headers.location)).to.contain('error=invalid_request');
        expect(String(r.headers.location)).not.to.contain('/interaction/');
      });
    });

    it('does not allow code_challenge_method=plain', () => {
      pkce().then((p) => {
        const q = new URLSearchParams({ client_id: app.clientId, redirect_uri: app.redirectUri, response_type: 'code', scope: 'openid', state: 's', code_challenge: p.challenge, code_challenge_method: 'plain' });
        authorize(q.toString()).then((r) => expect(String(r.headers.location)).to.contain('error=invalid_request'));
      });
    });

    it('has no implicit flow: response_type token / id_token are refused', () => {
      pkce().then((p) => {
        for (const rt of ['token', 'id_token', 'id_token token', 'code token']) {
          const q = new URLSearchParams({ client_id: app.clientId, redirect_uri: app.redirectUri, response_type: rt, scope: 'openid', state: 's', nonce: 'n', code_challenge: p.challenge, code_challenge_method: 'S256' });
          authorize(q.toString()).then((r) => {
            const loc = String(r.headers.location ?? '');
            expect(loc.includes('error=') || r.status === 400, rt).to.eq(true);
            expect(loc).not.to.match(/[#&?](access_token|id_token)=/);
          });
        }
      });
    });

    it('rejects a request object / unknown scope gracefully', () => {
      pkce().then((p) => {
        authorize(authorizeQuery(app, { ...p, state: 's', nonce: 'n' }, { scope: 'openid does-not-exist' })).then((r) => {
          // Unknown scopes are dropped by oidc-provider; the request must never become an admin scope.
          expect(r.status).to.be.oneOf([302, 303, 400]);
        });
      });
    });

    it('returns the state unchanged on errors', () => {
      pkce().then((p) => {
        const q = new URLSearchParams({ client_id: app.clientId, redirect_uri: app.redirectUri, response_type: 'code', scope: 'openid', state: 'my-state-123', code_challenge: p.challenge, code_challenge_method: 'plain' });
        authorize(q.toString()).then((r) => expect(String(r.headers.location)).to.contain('state=my-state-123'));
      });
    });
  });

  describe('token endpoint', () => {
    it('returns correct ID token, access token and refresh token', () => {
      signIn(app, email, PASSWORD, { scope: SCOPE }).then((t) => {
        const idh = decodeJwt(t.id_token!).header;
        expect(idh.alg).to.eq('RS256');
        expect(t.claims.iss).to.eq(`${Cypress.config('baseUrl')}/oidc`);
        expect(t.claims.aud).to.eq(app.clientId);
        expect(t.claims.nonce).to.eq(t.begin.nonce);
        expect(t.claims.exp).to.be.greaterThan(t.claims.iat);
        expect(t.claims.auth_time).to.be.a('number');
        expect(t.access.aud).to.eq(`urn:sampguard:app:${app.clientId}`);
        expect(t.access.scope ?? '').to.contain('access');
        expect(t.expires_in).to.be.at.most(600);
        expect(t.refresh_token, 'refresh token with offline_access').to.be.a('string');
        // The ID token key id must be in the published JWKS.
        cy.request('/oidc/jwks').then((j) => expect(j.body.keys.map((k: any) => k.kid)).to.include(idh.kid));
      });
    });

    it('an authorization code works only once', () => {
      begin(app, { scope: SCOPE }).then((b) =>
        postLogin(b.uid, email, PASSWORD).then((l) =>
          finishLogin(app, l.body.data.redirectTo).then((r) => {
            exchange(app, r.code!, b.verifier).its('status').should('eq', 200);
            exchange(app, r.code!, b.verifier).then((again) => {
              expect(again.status).to.eq(400);
              expect(again.body.error).to.eq('invalid_grant');
            });
          }),
        ),
      );
    });

    it('rejects a wrong PKCE verifier, wrong redirect_uri, and a code with no verifier', () => {
      const attempt = (mutate: (b: { verifier: string }) => Record<string, string>, expectedError = 'invalid_grant') =>
        begin(app).then((b) =>
          postLogin(b.uid, email, PASSWORD).then((l) =>
            finishLogin(app, l.body.data.redirectTo).then((r) => {
              const extra = mutate(b);
              const form: Record<string, string> = { grant_type: 'authorization_code', code: r.code!, redirect_uri: app.redirectUri, code_verifier: b.verifier, ...extra };
              if (extra.code_verifier === '') delete form.code_verifier;
              return tokenCall(app, form).then((res) => {
                expect(res.status).to.eq(400);
                expect(res.body.error).to.be.oneOf([expectedError, 'invalid_request']);
              });
            }),
          ),
        );
      attempt(() => ({ code_verifier: 'x'.repeat(64) }));
      attempt(() => ({ redirect_uri: `${app.redirectUri}/other` }));
      attempt(() => ({ code_verifier: '' }), 'invalid_request');
    });

    it('a code issued to one app cannot be used by another', () => {
      createApp({ accessPolicy: 'open' }).then((other) => {
        begin(app).then((b) =>
          postLogin(b.uid, email, PASSWORD).then((l) =>
            finishLogin(app, l.body.data.redirectTo).then((r) => {
              exchange(other, r.code!, b.verifier).then((res) => {
                expect(res.status).to.be.oneOf([400, 401]);
                expect(res.body.error).to.be.oneOf(['invalid_grant', 'invalid_client']);
              });
            }),
          ),
        );
      });
    });

    it('rejects a wrong or missing client secret (confidential client)', () => {
      expect(app.clientSecret, 'web apps are confidential').to.be.a('string');
      begin(app).then((b) =>
        postLogin(b.uid, email, PASSWORD).then((l) =>
          finishLogin(app, l.body.data.redirectTo).then((r) => {
            exchange({ ...app, clientSecret: 'wrong-secret' }, r.code!, b.verifier).its('status').should('eq', 401);
            exchange({ ...app, clientSecret: undefined }, r.code!, b.verifier).its('status').should('be.oneOf', [400, 401]);
          }),
        ),
      );
    });

    it('has no password (ROPC) grant', () => {
      tokenCall(app, { grant_type: 'password', username: email, password: PASSWORD, scope: 'openid' }).then((r) => {
        expect(r.status).to.eq(400);
        expect(r.body.error).to.be.oneOf(['unsupported_grant_type', 'unauthorized_client']);
        expect(r.body).not.to.have.property('access_token');
      });
    });

    it('does not answer GET on the token endpoint', () => {
      cy.request({ url: '/oidc/token', failOnStatusCode: false }).its('status').should('be.oneOf', [400, 404, 405]);
    });
  });

  describe('refresh tokens', () => {
    it('rotates on use, and reusing the old token fails', () => {
      signIn(app, email, PASSWORD, { scope: SCOPE }).then((t) => {
        tokenCall(app, { grant_type: 'refresh_token', refresh_token: t.refresh_token! }).then((r1) => {
          expect(r1.status).to.eq(200);
          expect(r1.body.refresh_token).to.be.a('string').and.not.eq(t.refresh_token);
          expect(r1.body.access_token).to.be.a('string');
          // Old token is spent.
          tokenCall(app, { grant_type: 'refresh_token', refresh_token: t.refresh_token! }).then((r2) => {
            expect(r2.status).to.eq(400);
            expect(r2.body.error).to.eq('invalid_grant');
          });
        });
      });
    });

    it('is bound to the client that received it', () => {
      createApp({ accessPolicy: 'open' }).then((other) => {
        signIn(app, email, PASSWORD, { scope: SCOPE }).then((t) => {
          tokenCall(other, { grant_type: 'refresh_token', refresh_token: t.refresh_token! }).then((r) => expect(r.status).to.eq(400));
        });
      });
    });
  });

  describe('introspection and revocation', () => {
    it('reports active tokens, then inactive after revocation', () => {
      signIn(app, email, PASSWORD, { scope: SCOPE }).then((t) => {
        const call = (path: string, token: string, hint?: string) => {
          const headers = { authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}` };
          return cy.request({ method: 'POST', url: path, form: true, body: { token, ...(hint ? { token_type_hint: hint } : {}) }, headers, failOnStatusCode: false });
        };
        call('/oidc/token/introspection', t.refresh_token!, 'refresh_token').its('body.active').should('eq', true);
        call('/oidc/token/revocation', t.refresh_token!, 'refresh_token').its('status').should('eq', 200);
        call('/oidc/token/introspection', t.refresh_token!, 'refresh_token').its('body.active').should('eq', false);
        tokenCall(app, { grant_type: 'refresh_token', refresh_token: t.refresh_token! }).its('status').should('eq', 400);
      });
    });

    it('introspection needs client authentication', () => {
      cy.request({ method: 'POST', url: '/oidc/token/introspection', form: true, body: { token: 'anything' }, failOnStatusCode: false }).its('status').should('be.oneOf', [400, 401]);
    });

    it('a client cannot introspect another client\'s tokens as active data', () => {
      createApp({ accessPolicy: 'open' }).then((other) => {
        signIn(app, email, PASSWORD, { scope: SCOPE }).then((t) => {
          cy.request({ method: 'POST', url: '/oidc/token/introspection', form: true, body: { token: t.refresh_token }, headers: { authorization: `Basic ${btoa(`${other.clientId}:${other.clientSecret}`)}` }, failOnStatusCode: false }).then((r) => {
            expect(r.body.active, 'must not reveal foreign tokens').to.not.eq(true);
          });
        });
      });
    });
  });

  describe('single sign-on and prompts', () => {
    it('a second app signs the same user in without asking for a password', () => {
      createApp({ accessPolicy: 'open', defaultRole: 'User' }).then((second) => {
        signIn(app, email, PASSWORD).then((first) => {
          // Cookies from the first sign-in are still in the jar: keepSession.
          begin(second, {}, { keepSession: true }).then((b) => {
            follow(b.location, second.redirectUri).then((url) => {
              const u = new URL(url);
              expect(u.searchParams.get('code'), 'code without any login step').to.be.a('string');
              exchange(second, u.searchParams.get('code')!, b.verifier).then((tok) => {
                expect(decodeJwt(tok.body.id_token).payload.sub).to.eq(first.claims.sub);
              });
            });
          });
        });
      });
    });

    it('prompt=none without a session returns login_required', () => {
      cy.clearCookies();
      cy.task<{ verifier: string; challenge: string }>('pkce').then((p) => {
        authorize(authorizeQuery(app, { ...p, state: 'abc', nonce: 'n' }, { prompt: 'none' })).then((r) => {
          const loc = String(r.headers.location);
          expect(loc).to.contain(app.redirectUri);
          expect(loc).to.contain('error=login_required');
          expect(loc).to.contain('state=abc');
        });
      });
    });

    it('prompt=none with a session returns a code silently', () => {
      signIn(app, email, PASSWORD);
      cy.task<{ verifier: string; challenge: string }>('pkce').then((p) => {
        authorize(authorizeQuery(app, { ...p, state: 'abc', nonce: 'n' }, { prompt: 'none' })).then((r) => {
          follow(String(r.headers.location), app.redirectUri).then((url) => expect(new URL(url).searchParams.get('code')).to.be.a('string'));
        });
      });
    });

    it('prompt=login forces the sign-in page even with a session', () => {
      signIn(app, email, PASSWORD);
      begin(app, { prompt: 'login' }, { keepSession: true }).then((b) => {
        cy.request({ url: b.location, followRedirect: false }).then((r) => expect(String(r.headers.location)).to.contain('/signin?uid='));
      });
    });

    it('login_hint prefills the email on the sign-in page', () => {
      begin(app, { login_hint: email }).then((b) => {
        cy.request(`/api/v1/interaction/${b.uid}/details`).then((r) => expect(r.body.data.loginHint).to.eq(email));
      });
    });
  });

  describe('logout', () => {
    it('ends the session, returns to the registered post-logout URI with state, and SSO is gone', () => {
      signIn(app, email, PASSWORD).then((t) => {
        const post = `${Cypress.config('baseUrl')}/e2e-rp/logged-out`;
        const q = new URLSearchParams({ id_token_hint: t.id_token!, post_logout_redirect_uri: post, state: 'bye' });
        cy.request(`/oidc/session/end?${q}`).then((page) => {
          const html = String(page.body);
          const xsrf = /name="xsrf" value="([^"]+)"/.exec(html)?.[1];
          expect(xsrf, 'logout confirmation form').to.be.a('string');
          cy.request({ method: 'POST', url: '/oidc/session/end/confirm', form: true, body: { xsrf, logout: 'yes' }, followRedirect: false, failOnStatusCode: false }).then((r) => {
            expect(String(r.headers.location)).to.contain(post);
            expect(String(r.headers.location)).to.contain('state=bye');
          });
        });
        cy.task<{ verifier: string; challenge: string }>('pkce').then((p) =>
          authorize(authorizeQuery(app, { ...p, state: 'x', nonce: 'n' }, { prompt: 'none' })).then((r) => expect(String(r.headers.location)).to.contain('error=login_required')),
        );
      });
    });

    it('refuses an unregistered post_logout_redirect_uri', () => {
      signIn(app, email, PASSWORD).then((t) => {
        const q = new URLSearchParams({ id_token_hint: t.id_token!, post_logout_redirect_uri: 'https://evil.example/', state: 'x' });
        cy.request({ url: `/oidc/session/end?${q}`, failOnStatusCode: false, followRedirect: false }).then((r) => {
          expect(r.status).to.be.oneOf([400, 200]);
          expect(String(r.headers.location ?? '')).not.to.contain('evil.example');
        });
      });
    });
  });

  describe('machine-to-machine and SPA clients', () => {
    it('client_credentials works for a machine app that allows it', () => {
      createApp({ type: 'machine', allowClientCredentials: true, redirectUris: [], roles: ['Service'] }).then((m) => {
        tokenCall(m, { grant_type: 'client_credentials', scope: 'access' }).then((r) => {
          expect(r.status, JSON.stringify(r.body)).to.eq(200);
          expect(r.body.access_token).to.be.a('string');
          expect(r.body).not.to.have.property('id_token');
          expect(r.body).not.to.have.property('refresh_token');
        });
        tokenCall({ ...m, clientSecret: 'wrong' }, { grant_type: 'client_credentials', scope: 'access' }).its('status').should('eq', 401);
      });
    });

    it('client_credentials is refused for a normal web app', () => {
      tokenCall(app, { grant_type: 'client_credentials' }).then((r) => {
        expect(r.status).to.eq(400);
        expect(r.body.error).to.be.oneOf(['unauthorized_client', 'unsupported_grant_type', 'invalid_scope']);
      });
    });

    it('a SPA (public client) has no secret and still needs PKCE', () => {
      createApp({ type: 'spa', accessPolicy: 'open', defaultRole: 'User' }).then((spa) => {
        expect(spa.clientSecret ?? null).to.eq(null);
        signIn(spa, email, PASSWORD).its('claims.aud').should('eq', spa.clientId);
        begin(spa).then((b) =>
          postLogin(b.uid, email, PASSWORD).then((l) =>
            finishLogin(spa, l.body.data.redirectTo).then((r) => exchange(spa, r.code!, 'w'.repeat(60)).its('status').should('eq', 400)),
          ),
        );
      });
    });
  });

  describe('interaction endpoints', () => {
    it('are not usable with an unknown uid', () => {
      for (const path of ['details', 'abort']) {
        cy.request({ method: path === 'abort' ? 'POST' : 'GET', url: `/api/v1/interaction/nope/${path}`, failOnStatusCode: false }).then((r) => {
          expect(r.status).to.eq(400);
          expect(errorCode(r)).to.eq('INTERACTION_EXPIRED');
        });
      }
    });

    it('abort returns access_denied to the app', () => {
      begin(app).then((b) =>
        cy.request({ method: 'POST', url: `/api/v1/interaction/${b.uid}/abort`, body: {} }).then((r) =>
          finishLogin(app, r.body.data.redirectTo).then((f) => {
            expect(f.error).to.eq('access_denied');
            expect(f.state).to.eq(b.state);
          }),
        ),
      );
    });
  });
});
