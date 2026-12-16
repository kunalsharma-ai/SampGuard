import { adminDelete, adminGet, adminPost, createActiveUser, createApp, data } from '../support/api';
import { mailbox } from '../support/mail';
import { begin, postLogin, signIn, type TestApp } from '../support/oidc';
import { PASSWORD, uniqEmail } from '../support/ids';

describe('Security', () => {
  let app: TestApp;
  let email: string;

  before(() => {
    email = uniqEmail('sec');
    createApp({ accessPolicy: 'open', defaultRole: 'User' }).then((a) => {
      app = a;
      createActiveUser(email);
    });
  });

  describe('cross-origin access (CORS)', () => {
    const evil = 'https://evil.example';

    it('the API never allows another origin', () => {
      for (const url of ['/api/v1/public-config', '/api/v1/health', '/api/v1/signup']) {
        cy.request({ method: 'GET', url, headers: { origin: evil }, failOnStatusCode: false }).then((r) => {
          expect(r.headers['access-control-allow-origin'], url).to.eq(undefined);
          expect(r.headers['access-control-allow-credentials'], url).to.eq(undefined);
        });
      }
    });

    it('preflight requests get no permission', () => {
      cy.request({ method: 'OPTIONS', url: '/api/v1/signup', headers: { origin: evil, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' }, failOnStatusCode: false }).then((r) => {
        expect(r.headers['access-control-allow-origin']).to.eq(undefined);
        expect(r.headers['access-control-allow-methods']).to.eq(undefined);
      });
    });

    it('the Admin API does not allow another origin even with a valid token', () => {
      cy.request({ url: '/api/v1/admin/overview', headers: { origin: evil }, failOnStatusCode: false }).then((r) => expect(r.headers['access-control-allow-origin']).to.eq(undefined));
    });

    it('the token endpoint does not allow another origin for an app that is not a browser app', () => {
      cy.request({ method: 'POST', url: '/oidc/token', headers: { origin: evil }, form: true, body: { grant_type: 'authorization_code' }, failOnStatusCode: false }).then((r) => {
        expect(r.headers['access-control-allow-origin']).to.not.eq(evil);
        expect(r.headers['access-control-allow-origin']).to.not.eq('*');
      });
    });
  });

  describe('client IP cannot be spoofed (matters for IP blocks and rate limits)', () => {
    it('an X-Forwarded-For / X-Real-IP header from the client is ignored', () => {
      const fake = '198.51.100.99';
      begin(app).then((b) =>
        postLogin(b.uid, email, PASSWORD, { 'x-forwarded-for': fake, 'x-real-ip': fake, forwarded: `for=${fake}` }).then((r) => {
          expect(r.status).to.eq(200);
          adminGet(`/audit?actor=${encodeURIComponent(email)}&action=login.success&limit=1`).then((a) => {
            expect(String(data<any[]>(a)[0].ip)).not.to.contain(fake);
          });
        }),
      );
    });

    it('a spoofed header does not dodge a per-user IP block either', () => {
      const victim = uniqEmail('spoof');
      createActiveUser(victim).then((u) => {
        signIn(app, victim, PASSWORD);
        adminGet(`/audit?actor=${encodeURIComponent(victim)}&action=login.success&limit=1`).then((a) => {
          const ip = String(data<any[]>(a)[0].ip).replace(/^::ffff:/, '');
          adminPost('/ip-blocks', { entries: [ip], scope: 'users', userIds: [u.id] }).then((rule) => {
            begin(app).then((b) =>
              postLogin(b.uid, victim, PASSWORD, { 'x-forwarded-for': '198.51.100.123' }).then((r) => {
                expect(r.status).to.eq(403);
                expect(r.body.error.code).to.eq('IP_BLOCKED');
              }),
            );
            adminDelete(`/ip-blocks/${data<any>(rule).id}`).its('status').should('eq', 200);
          });
        });
      });
    });
  });

  describe('cookies and headers', () => {
    it('SampGuard cookies are HttpOnly and SameSite=Lax', () => {
      cy.task<{ verifier: string; challenge: string }>('pkce').then((p) => {
        const q = new URLSearchParams({ client_id: app.clientId, redirect_uri: app.redirectUri, response_type: 'code', scope: 'openid', state: 's', nonce: 'n', code_challenge: p.challenge, code_challenge_method: 'S256' });
        cy.request({ url: `/oidc/auth?${q}`, followRedirect: false }).then((r) => {
          const cookies = ([] as string[]).concat((r.headers['set-cookie'] as string | string[]) ?? []);
          expect(cookies.length, 'cookies set').to.be.greaterThan(0);
          for (const c of cookies) {
            expect(c, c).to.match(/HttpOnly/i);
            expect(c, c).to.match(/SameSite=Lax/i);
          }
        });
      });
    });

    it('API responses carry hardening headers and no framework banner', () => {
      cy.request('/api/v1/public-config').then((r) => {
        expect(r.headers['x-content-type-options']).to.eq('nosniff');
        expect(r.headers['content-security-policy']).to.contain("default-src 'none'");
        expect(r.headers['content-security-policy']).to.contain("frame-ancestors 'none'");
        expect(r.headers['cache-control']).to.contain('no-store');
        expect(r.headers).not.to.have.property('x-powered-by');
        expect(r.headers.server ?? '').not.to.match(/express|node/i);
      });
    });

    it('the sign-in and console pages cannot be framed (clickjacking)', () => {
      for (const path of ['/signin', '/admin/']) {
        cy.request(path).its('headers.x-frame-options').should('match', /deny/i);
      }
    });

    it('error responses never contain stack traces or file paths', () => {
      cy.request({ method: 'POST', url: '/api/v1/signup', body: '{', headers: { 'content-type': 'application/json' }, failOnStatusCode: false }).then((r) => {
        expect(JSON.stringify(r.body)).not.to.match(/node_modules|\.ts:|\.js:|at \w+ \(/);
      });
      cy.request({ url: '/api/v1/admin/users/%00', failOnStatusCode: false }).then((r) => expect(r.status).to.be.lessThan(500));
    });
  });

  describe('input handling', () => {
    it('rejects an oversized body with 413 (not a 500)', () => {
      cy.request({ method: 'POST', url: '/api/v1/signup', body: { name: 'Big Person', email: uniqEmail(), website: 'x'.repeat(40_000) }, failOnStatusCode: false }).then((r) => {
        expect(r.status).to.eq(413);
      });
    });

    it('does not treat non-JSON bodies as JSON', () => {
      cy.request({ method: 'POST', url: '/api/v1/signup', body: '{"name":"Text Person","email":"t@e2e.test"}', headers: { 'content-type': 'text/plain' }, failOnStatusCode: false }).its('status').should('eq', 400);
    });

    it('query-string operators do not reach the database', () => {
      adminGet('/users?q[$ne]=x').its('status').should('eq', 400);
      adminGet('/users?status[$ne]=active').its('status').should('eq', 400);
      adminGet('/audit?actor[$regex]=.*').its('status').should('eq', 400);
    });

    it('operators in JSON bodies are refused', () => {
      cy.request({ method: 'POST', url: '/api/v1/signup', body: { name: 'Op Person', email: { $gt: '' }, website: '' }, failOnStatusCode: false }).its('status').should('eq', 400);
      cy.request({ method: 'POST', url: '/api/v1/activation', body: { token: { $ne: null }, password: PASSWORD }, failOnStatusCode: false }).its('status').should('eq', 400);
    });

    it('HTML in names is stored as text and never executed or echoed unescaped in mail', () => {
      const e = uniqEmail('xss');
      cy.request('POST', '/api/v1/signup', { name: '<script>alert(1)</script>Mallory', email: e, website: '' }).its('status').should('eq', 202);
      mailbox.waitFor(e).then((m) => {
        expect(m.html).not.to.contain('<script>alert(1)</script>');
      });
    });

    it('activation links in mail use the configured public URL, not a client-supplied host', () => {
      const e = uniqEmail('host');
      cy.request({ method: 'POST', url: '/api/v1/signup', body: { name: 'Host Person', email: e, website: '' }, headers: { 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https' } }).its('status').should('eq', 202);
      mailbox.waitFor(e).then((m) => {
        expect(m.text).to.contain(`${Cypress.config('baseUrl')}/activate?token=`);
        expect(m.text).not.to.contain('evil.example');
      });
    });

    it('unknown paths and traversal attempts on the web app are harmless', () => {
      for (const path of ['/..%2f..%2fetc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/admin/..%2f..%2fetc/passwd', '/.env', '/package.json', '/src/main.tsx']) {
        cy.request({ url: path, failOnStatusCode: false }).then((r) => {
          expect(r.status, path).to.be.lessThan(500);
          expect(String(r.body), path).not.to.match(/root:x:0|MASTER_KEY|COOKIE_SECRETS|MONGO_/);
        });
      }
    });
  });

  describe('secrets', () => {
    it('no response of the Admin API contains hashes or secrets', () => {
      for (const path of ['/applications', '/providers', '/users?limit=100', '/overview', '/audit?limit=100', '/ip-blocks']) {
        adminGet(path).then((r) => expect(JSON.stringify(r.body), path).not.to.match(/secretHash|secretEnc|passwordHash|\$argon2|MASTER_KEY|tokenHash/));
      }
    });

    it('the public web bundles contain no server secrets', () => {
      cy.request('/').then((r) => {
        const assets = [...String(r.body).matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]!);
        expect(assets.length).to.be.greaterThan(0);
        for (const a of assets) {
          cy.request(a).then((js) => expect(String(js.body)).not.to.match(/MASTER_KEY|COOKIE_SECRETS|MONGO_ROOT|clientSecret"?\s*[:=]\s*"[A-Za-z0-9_-]{20,}"/));
        }
      });
    });

    it('passwords are never echoed in login errors', () => {
      begin(app).then((b) => postLogin(b.uid, email, 'My-Very-Secret-Attempt-1').then((r) => expect(JSON.stringify(r.body)).not.to.contain('My-Very-Secret-Attempt-1')));
    });
  });

  describe('sessions', () => {
    it('an access token is a signed JWT with a short life and the right type', () => {
      signIn(app, email, PASSWORD).then((t) => {
        const [h, p] = t.access_token.split('.');
        const header = JSON.parse(atob(h!.replace(/-/g, '+').replace(/_/g, '/')));
        expect(header.alg).to.eq('RS256');
        expect(header.typ).to.match(/at\+jwt/i);
        expect(t.access.exp - t.access.iat).to.be.at.most(900);
        expect(p).to.be.a('string');
      });
    });

    it('an ID token cannot be used as a bearer token on the /me API', () => {
      signIn({ id: '', clientId: 'sampguard-workspace', redirectUri: `${Cypress.config('baseUrl')}/callback` }, email, PASSWORD).then((t) => {
        cy.request({ url: '/api/v1/me', headers: { authorization: `Bearer ${t.id_token}` }, failOnStatusCode: false }).its('status').should('eq', 401);
      });
    });
  });
});
