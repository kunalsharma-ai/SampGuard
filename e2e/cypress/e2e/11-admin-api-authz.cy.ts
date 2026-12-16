import { admin, adminPost, consoleToken, createActiveUser, createApp, expectError, adminToken, adminPatch } from '../support/api';
import { begin, exchange, finishLogin, postLogin, signIn, type TestApp } from '../support/oidc';
import { PASSWORD, uniqEmail } from '../support/ids';

const READS = ['/overview', '/applications', '/providers', '/users', '/ip-blocks', '/audit', '/ip-blocks/recent-ips?userIds=000000000000000000000000'];

describe('Admin API authorization', () => {
  describe('authentication', () => {
    it('every endpoint refuses a request without a token (401 UNAUTHENTICATED)', () => {
      for (const path of READS) {
        cy.request({ url: `/api/v1/admin${path}`, failOnStatusCode: false }).then((r) => {
          expect(r.status, path).to.eq(401);
          expect(r.body.error.code, path).to.eq('UNAUTHENTICATED');
        });
      }
    });

    it('refuses writes without a token too', () => {
      for (const [method, path] of [['POST', '/applications'], ['POST', '/users'], ['POST', '/providers'], ['POST', '/ip-blocks'], ['PATCH', '/users/000000000000000000000000'], ['DELETE', '/applications/000000000000000000000000']] as const) {
        cy.request({ method, url: `/api/v1/admin${path}`, body: {}, failOnStatusCode: false }).its('status').should('eq', 401);
      }
    });

    it('refuses garbage, malformed and tampered tokens (401 INVALID_TOKEN)', () => {
      adminToken().then((good) => {
        const [h, p, s] = good.split('.');
        const flipped = `${h}.${p}.${s!.slice(0, -4)}AAAA`;
        const none = `${btoa(JSON.stringify({ alg: 'none', typ: 'at+jwt' })).replace(/=/g, '')}.${p}.`;
        for (const bad of ['garbage', 'a.b.c', flipped, none, `${h}.${btoa('{"sub":"x"}').replace(/=/g, '')}.${s}`]) {
          cy.request({ url: '/api/v1/admin/overview', headers: { authorization: `Bearer ${bad}` }, failOnStatusCode: false }).then((r) => {
            expect(r.status, bad.slice(0, 30)).to.eq(401);
            expect(r.body.error.code).to.eq('INVALID_TOKEN');
          });
        }
      });
    });

    it('refuses other auth schemes', () => {
      adminToken().then((good) => {
        cy.request({ url: '/api/v1/admin/overview', headers: { authorization: `Basic ${good}` }, failOnStatusCode: false }).its('status').should('eq', 401);
        cy.request({ url: `/api/v1/admin/overview?access_token=${good}`, failOnStatusCode: false }).its('status').should('eq', 401);
      });
    });

    it('refuses a token that was issued for another app (wrong audience)', () => {
      createApp({ accessPolicy: 'open' }).then((other) => {
        const email = uniqEmail('aud');
        createActiveUser(email, { consoleRole: 'super_admin' }).then(() => {
          signIn(other, email, PASSWORD, { scope: 'openid access' }).then((t) => {
            cy.request({ url: '/api/v1/admin/overview', headers: { authorization: `Bearer ${t.access_token}` }, failOnStatusCode: false }).then((r) => {
              expect(r.status).to.eq(401);
              expect(r.body.error.code).to.eq('INVALID_TOKEN');
            });
          });
        });
      });
    });

    it('refuses an ID token used as an access token', () => {
      const ws: TestApp = { id: '', clientId: 'sampguard-console', redirectUri: `${Cypress.config('baseUrl')}/admin/callback` };
      signIn(ws, Cypress.env('ADMIN_EMAIL'), Cypress.env('ADMIN_PASSWORD')).then((t) => {
        cy.request({ url: '/api/v1/admin/overview', headers: { authorization: `Bearer ${t.id_token}` }, failOnStatusCode: false }).its('status').should('eq', 401);
      });
    });

    it('an admin API token is not valid for the /me API', () => {
      adminToken().then((tok) => cy.request({ url: '/api/v1/me', headers: { authorization: `Bearer ${tok}` }, failOnStatusCode: false }).its('status').should('be.oneOf', [401, 403]));
    });
  });

  describe('roles', () => {
    let viewer: string;
    let adminTok: string;
    let appId: string;
    let viewerId: string;
    let adminId: string;

    before(() => {
      const v = uniqEmail('role-viewer');
      const a = uniqEmail('role-admin');
      createActiveUser(v, { consoleRole: 'viewer' }).then((u) => {
        viewerId = u.id;
        consoleToken(v, PASSWORD).then((t) => (viewer = t));
      });
      createActiveUser(a, { consoleRole: 'admin' }).then((u) => {
        adminId = u.id;
        consoleToken(a, PASSWORD).then((t) => (adminTok = t));
      });
      createApp().then((app) => (appId = app.id));
    });

    it('viewer: can read everything', () => {
      for (const path of READS.slice(0, 6)) {
        admin('GET', path, undefined, viewer).its('status').should('eq', 200);
      }
    });

    it('viewer: cannot change anything (403 FORBIDDEN)', () => {
      const writes: [Parameters<typeof admin>[0], string, object][] = [
        ['POST', '/applications', { name: 'Nope App' }],
        ['PATCH', `/applications/${appId}`, { name: 'Renamed' }],
        ['POST', `/applications/${appId}/rotate-secret`, {}],
        ['POST', '/users', { email: uniqEmail('v'), name: 'Nope Nope' }],
        ['PATCH', `/users/${adminId}`, { name: 'Renamed Admin' }],
        ['POST', `/users/${adminId}/disable`, {}],
        ['PUT', `/users/${adminId}/access/x`, { roles: [], status: 'active' }],
        ['POST', '/providers', { type: 'oidc', displayName: 'Nope' }],
        ['PATCH', '/providers/password', { enabled: true }],
        ['POST', '/ip-blocks', { entries: ['203.0.113.9'], scope: 'users', userIds: [adminId] }],
      ];
      for (const [m, p, b] of writes) {
        admin(m, p, b, viewer).then((r) => {
          expect(r.status, `${m} ${p}`).to.eq(403);
          expect(r.body.error.code).to.eq('FORBIDDEN');
        });
      }
    });

    it('admin: can create apps and invite ordinary users', () => {
      admin('POST', '/applications', { name: 'Admin Made App', redirectUris: [`${Cypress.config('baseUrl')}/e2e-rp/x`] }, adminTok).its('status').should('eq', 201);
      admin('POST', '/users', { email: uniqEmail('by-admin'), name: 'Invited By Admin' }, adminTok).its('status').should('eq', 201);
    });

    it('admin: cannot add or change administrators (needs super admin)', () => {
      admin('POST', '/users', { email: uniqEmail('mk-admin'), name: 'Wannabe Admin', consoleRole: 'admin' }, adminTok).then((r) => expectError(r, 403, 'FORBIDDEN'));
      admin('PATCH', `/users/${viewerId}`, { consoleRole: 'admin' }, adminTok).then((r) => expectError(r, 403, 'FORBIDDEN'));
    });

    it('admin: cannot delete apps or providers (super admin only)', () => {
      admin('DELETE', `/applications/${appId}`, undefined, adminTok).then((r) => expectError(r, 403, 'FORBIDDEN'));
      admin('DELETE', '/providers/password', undefined, adminTok).then((r) => expectError(r, 403, 'FORBIDDEN'));
    });

    it('super admin: can add an admin and change another admin\'s role', () => {
      adminPost('/users', { email: uniqEmail('new-admin'), name: 'New Admin Person', consoleRole: 'admin' }).its('status').should('eq', 201);
      adminPatch(`/users/${adminId}`, { consoleRole: 'viewer' }).its('status').should('eq', 200);
      adminPatch(`/users/${adminId}`, { consoleRole: 'admin' }).its('status').should('eq', 200);
    });

    it('role changes take effect immediately, without a new token', () => {
      const e = uniqEmail('demote');
      createActiveUser(e, { consoleRole: 'admin' }).then((u) => {
        consoleToken(e, PASSWORD).then((tok) => {
          admin('POST', '/applications', { name: 'Before Demotion', redirectUris: [`${Cypress.config('baseUrl')}/e2e-rp/d`] }, tok).its('status').should('eq', 201);
          adminPatch(`/users/${u.id}`, { consoleRole: 'viewer' }).its('status').should('eq', 200);
          admin('POST', '/applications', { name: 'After Demotion' }, tok).its('status').should('eq', 403);
          admin('GET', '/overview', undefined, tok).its('status').should('eq', 200);
          adminPatch(`/users/${u.id}`, { consoleRole: null }).its('status').should('eq', 200);
          admin('GET', '/overview', undefined, tok).its('status').should('eq', 403);
        });
      });
    });

    it('a disabled admin\'s token stops working immediately (401)', () => {
      const e = uniqEmail('dis-admin');
      createActiveUser(e, { consoleRole: 'admin' }).then((u) => {
        consoleToken(e, PASSWORD).then((tok) => {
          admin('GET', '/overview', undefined, tok).its('status').should('eq', 200);
          adminPost(`/users/${u.id}/disable`).its('status').should('eq', 200);
          admin('GET', '/overview', undefined, tok).then((r) => expectError(r, 401, 'INVALID_TOKEN'));
        });
      });
    });

    it('nobody can change their own role or disable themselves (SELF_CHANGE)', () => {
      const e = uniqEmail('self');
      createActiveUser(e, { consoleRole: 'super_admin' }).then((u) => {
        consoleToken(e, PASSWORD).then((tok) => {
          admin('PATCH', `/users/${u.id}`, { consoleRole: 'viewer' }, tok).then((r) => expectError(r, 400, 'SELF_CHANGE'));
          admin('POST', `/users/${u.id}/disable`, {}, tok).then((r) => expectError(r, 400, 'SELF_CHANGE'));
        });
      });
    });
  });

  describe('console sign-in token', () => {
    it('without the "access" scope the token cannot call the Admin API', () => {
      const consoleApp: TestApp = { id: '', clientId: 'sampguard-console', redirectUri: `${Cypress.config('baseUrl')}/admin/callback` };
      begin(consoleApp, { scope: 'openid profile email' }).then((b) =>
        postLogin(b.uid, Cypress.env('ADMIN_EMAIL'), Cypress.env('ADMIN_PASSWORD')).then((l) =>
          finishLogin(consoleApp, l.body.data.redirectTo).then((f) =>
            exchange(consoleApp, f.code!, b.verifier).then((tok) => {
              const at = tok.body.access_token as string;
              cy.request({ url: '/api/v1/admin/overview', headers: { authorization: `Bearer ${at}` }, failOnStatusCode: false }).its('status').should('be.oneOf', [401, 403]);
            }),
          ),
        ),
      );
    });
  });

  it('unknown admin routes are 404 (and need auth first)', () => {
    cy.request({ url: '/api/v1/admin/nope', failOnStatusCode: false }).its('status').should('be.oneOf', [401, 404]);
    admin('GET', '/nope').then((r) => expect(r.status).to.eq(404));
  });
});
