import { adminDelete, adminGet, adminPatch, adminPut, createActiveUser, createApp, data, expectError, grantAccess } from '../support/api';
import { begin, signIn, signInDenied, type TestApp } from '../support/oidc';
import { PASSWORD, uniqEmail } from '../support/ids';

const ENTITLE = { scope: 'openid profile email entitlements' };
const accessOf = (userId: string, clientId: string) =>
  adminGet(`/users/${userId}`).then((r) => (data<any>(r).access as any[]).find((a) => a.clientId === clientId));
const reasonOf = (res: Cypress.Response<any>) => res.body?.error?.details?.reason as string | undefined;

describe('Access policy per app', () => {
  describe('restricted app', () => {
    let app: TestApp;
    let email: string;
    let userId: string;

    before(() => {
      createApp({ accessPolicy: 'restricted', roles: ['User', 'Manager'], name: 'E2E Restricted' }).then((a) => {
        app = a;
        email = uniqEmail('restricted');
        createActiveUser(email).then((u) => (userId = u.id));
      });
    });

    it('walks the whole life cycle: no access → requested → approved → revoked → removed', () => {
      // 1. No access yet: refused, and an access request is recorded.
      signInDenied(app, email, PASSWORD).then((r) => {
        expectError(r, 403, 'ACCESS_DENIED');
        expect(reasonOf(r)).to.eq('NO_ACCESS');
        expect(r.body.error.message).to.contain('E2E Restricted');
      });
      accessOf(userId, app.clientId).then((a) => expect(a.status).to.eq('requested'));

      // 2. Asking again says it is waiting.
      signInDenied(app, email, PASSWORD).then((r) => expect(reasonOf(r)).to.eq('ACCESS_REQUESTED'));

      // 3. An admin approves with a role.
      grantAccess(userId, app.clientId, ['Manager']).its('status').should('eq', 200);
      signIn(app, email, PASSWORD, ENTITLE).then((t) => {
        expect(t.claims.app_roles).to.deep.eq(['Manager']);
      });

      // 4. Changing roles shows up at the next sign-in.
      grantAccess(userId, app.clientId, ['User', 'Manager']).its('status').should('eq', 200);
      signIn(app, email, PASSWORD, ENTITLE).its('claims.app_roles').should('have.members', ['User', 'Manager']);

      // 5. Revoked.
      adminPut(`/users/${userId}/access/${app.clientId}`, { roles: ['User'], status: 'revoked' }).its('status').should('eq', 200);
      signInDenied(app, email, PASSWORD).then((r) => expect(reasonOf(r)).to.eq('ACCESS_REVOKED'));

      // 6. Removed completely: back to the start.
      adminDelete(`/users/${userId}/access/${app.clientId}`).its('status').should('eq', 200);
      signInDenied(app, email, PASSWORD).then((r) => expect(reasonOf(r)).to.eq('NO_ACCESS'));
    });

    it('access to one app does not give access to another', () => {
      createApp({ accessPolicy: 'restricted' }).then((other) => {
        grantAccess(userId, app.clientId).its('status').should('eq', 200);
        signIn(app, email, PASSWORD);
        signInDenied(other, email, PASSWORD).then((r) => expect(reasonOf(r)).to.eq('NO_ACCESS'));
      });
    });

    it('a temporary grant works until its end date', () => {
      const until = new Date(Date.now() + 3600_000).toISOString();
      grantAccess(userId, app.clientId, ['User'], { validUntil: until }).its('status').should('eq', 200);
      signIn(app, email, PASSWORD);
      accessOf(userId, app.clientId).then((a) => expect(new Date(a.validUntil).getTime()).to.be.closeTo(new Date(until).getTime(), 1000));
    });

    it('an access request never grants roles on its own', () => {
      const e = uniqEmail('norole');
      createActiveUser(e).then((u) => {
        signInDenied(app, e, PASSWORD);
        accessOf(u.id, app.clientId).then((a) => {
          expect(a.status).to.eq('requested');
          expect(a.roles).to.deep.eq([]);
        });
      });
    });
  });

  describe('open app', () => {
    it('lets any active user in and gives the default role', () => {
      createApp({ accessPolicy: 'open', defaultRole: 'User', roles: ['User', 'Admin'] }).then((app) => {
        const email = uniqEmail('open');
        createActiveUser(email).then((u) => {
          signIn(app, email, PASSWORD, ENTITLE).its('claims.app_roles').should('deep.eq', ['User']);
          accessOf(u.id, app.clientId).then((a) => {
            expect(a.status).to.eq('active');
            expect(a.roles).to.deep.eq(['User']);
          });
        });
      });
    });

    it('still honours an explicit revoke', () => {
      createApp({ accessPolicy: 'open', defaultRole: 'User' }).then((app) => {
        const email = uniqEmail('openrevoked');
        createActiveUser(email).then((u) => {
          signIn(app, email, PASSWORD);
          adminPut(`/users/${u.id}/access/${app.clientId}`, { roles: ['User'], status: 'revoked' }).its('status').should('eq', 200);
          signInDenied(app, email, PASSWORD).then((r) => expect(reasonOf(r)).to.eq('ACCESS_REVOKED'));
        });
      });
    });

    it('switching an app from open to restricted stops new users, keeps existing grants', () => {
      createApp({ accessPolicy: 'open', defaultRole: 'User' }).then((app) => {
        const old = uniqEmail('before');
        const fresh = uniqEmail('after');
        createActiveUser(old).then(() => {
          signIn(app, old, PASSWORD);
          adminPatch(`/applications/${app.id}`, { accessPolicy: 'restricted' }).its('status').should('eq', 200);
          signIn(app, old, PASSWORD);
          createActiveUser(fresh).then(() => signInDenied(app, fresh, PASSWORD).then((r) => expect(reasonOf(r)).to.eq('NO_ACCESS')));
        });
      });
    });
  });

  describe('application status', () => {
    const user = () => {
      const email = uniqEmail('status');
      return createActiveUser(email).then((u) => ({ ...u, email }));
    };

    it('a draft app is unavailable (APP_UNAVAILABLE)', () => {
      createApp({ accessPolicy: 'open', status: 'draft' }).then((app) =>
        user().then((u) => signInDenied(app, u.email, PASSWORD).then((r) => expect(reasonOf(r)).to.eq('APP_UNAVAILABLE'))),
      );
    });

    it('maintenance still works, retired does not, and re-activating restores it', () => {
      createApp({ accessPolicy: 'open', defaultRole: 'User' }).then((app) =>
        user().then((u) => {
          adminPatch(`/applications/${app.id}`, { status: 'maintenance' }).its('status').should('eq', 200);
          signIn(app, u.email, PASSWORD);
          adminPatch(`/applications/${app.id}`, { status: 'retired' }).its('status').should('eq', 200);
          signInDenied(app, u.email, PASSWORD).then((r) => expect(reasonOf(r)).to.eq('APP_UNAVAILABLE'));
          adminPatch(`/applications/${app.id}`, { status: 'active' }).its('status').should('eq', 200);
          signIn(app, u.email, PASSWORD);
        }),
      );
    });

    it('a deleted app can no longer start a sign-in', () => {
      createApp({ accessPolicy: 'open' }).then((app) => {
        adminDelete(`/applications/${app.id}`).its('status').should('eq', 200);
        begin(app).then((b) => expect(b.uid, 'no interaction for a deleted client').to.eq(''));
      });
    });
  });

  describe('built-in clients', () => {
    const consoleApp: TestApp = { id: '', clientId: 'sampguard-console', redirectUri: `${Cypress.config('baseUrl')}/admin/callback` };

    it('the Admin Console refuses ordinary users (NOT_ADMIN)', () => {
      const email = uniqEmail('notadmin');
      createActiveUser(email).then(() =>
        signInDenied(consoleApp, email, PASSWORD, ENTITLE).then((r) => {
          expectError(r, 403, 'ACCESS_DENIED');
          expect(reasonOf(r)).to.eq('NOT_ADMIN');
          expect(r.body.error.message).to.eq('Only SampGuard administrators can open the Admin Console.');
        }),
      );
    });

    it('the Admin Console accepts a viewer admin', () => {
      const email = uniqEmail('viewer');
      createActiveUser(email, { consoleRole: 'viewer' }).then(() => signIn(consoleApp, email, PASSWORD, ENTITLE).its('claims.email').should('eq', email));
    });

    it('the workspace accepts every active user without an access grant', () => {
      const email = uniqEmail('workspace');
      const ws: TestApp = { id: '', clientId: 'sampguard-workspace', redirectUri: `${Cypress.config('baseUrl')}/callback` };
      createActiveUser(email).then(() => signIn(ws, email, PASSWORD, ENTITLE).its('claims.email').should('eq', email));
    });

    it('a removed admin loses console access at the next sign-in', () => {
      const email = uniqEmail('demoted');
      createActiveUser(email, { consoleRole: 'admin' }).then((u) => {
        signIn(consoleApp, email, PASSWORD, ENTITLE);
        adminPatch(`/users/${u.id}`, { consoleRole: null }).its('status').should('eq', 200);
        signInDenied(consoleApp, email, PASSWORD, ENTITLE).then((r) => expect(reasonOf(r)).to.eq('NOT_ADMIN'));
      });
    });
  });

  describe('input checks', () => {
    it('rejects roles the app does not define (UNKNOWN_ROLE) and unknown apps / users', () => {
      createApp({ roles: ['User'] }).then((app) => {
        createActiveUser(uniqEmail('roles')).then((u) => {
          adminPut(`/users/${u.id}/access/${app.clientId}`, { roles: ['Nonexistent'], status: 'active' }).then((r) => expectError(r, 400, 'UNKNOWN_ROLE'));
          adminPut(`/users/${u.id}/access/no-such-app`, { roles: ['User'], status: 'active' }).then((r) => expect(r.status).to.eq(404));
          adminPut(`/users/${u.id}/access/${app.clientId}`, { roles: ['User'], status: 'banana' }).then((r) => expect(r.status).to.eq(400));
        });
        adminPut(`/users/000000000000000000000000/access/${app.clientId}`, { roles: ['User'], status: 'active' }).then((r) => expect(r.status).to.eq(404));
      });
    });
  });

  describe('sign-in page (UI)', () => {
    it('shows "No access to this app" and lets the user try another account', () => {
      createApp({ accessPolicy: 'restricted', name: 'E2E Locked App' }).then((app) => {
        const email = uniqEmail('ui-noaccess');
        createActiveUser(email).then(() => {
          begin(app).then((b) => {
            cy.getCookies().then((cs) => cs.forEach((c) => cy.setCookie(c.name, c.value, { path: c.path })));
            cy.visit(`/api/v1/interaction/${b.uid}`);
            cy.fill('Email', email);
            cy.fill('Password', PASSWORD);
            cy.contains('button', 'Sign in').click();
            cy.contains('No access to this app').should('be.visible');
            cy.contains('E2E Locked App').should('be.visible');
            cy.contains('button', 'Use another account').click();
            cy.contains('button', 'Sign in').should('be.visible');
            cy.field('Email').should('be.visible');
          });
        });
      });
    });

    it('"Back to <app>" returns to the app with access_denied', () => {
      createApp({ accessPolicy: 'restricted', name: 'E2E Back App' }).then((app) => {
        const email = uniqEmail('ui-back');
        createActiveUser(email).then(() => {
          begin(app).then((b) => {
            cy.getCookies().then((cs) => cs.forEach((c) => cy.setCookie(c.name, c.value, { path: c.path })));
            cy.visit(`/api/v1/interaction/${b.uid}`);
            cy.fill('Email', email);
            cy.fill('Password', PASSWORD);
            cy.contains('button', 'Sign in').click();
            cy.contains('button', 'Back to E2E Back App').click();
            cy.location('pathname', { timeout: 20000 }).should('contain', '/e2e-rp/');
            cy.location('search').should('contain', 'error=access_denied');
          });
        });
      });
    });
  });
});
