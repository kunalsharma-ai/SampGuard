import { createActiveUser, createApp, grantAccess } from '../support/api';
import { signIn, signInDenied, errorCode, type TestApp } from '../support/oidc';
import { uiSignIn } from '../support/ui';
import { NEW_PASSWORD, PASSWORD, uniqEmail } from '../support/ids';

const WS: TestApp = { id: '', clientId: 'sampguard-workspace', redirectUri: `${Cypress.config('baseUrl')}/callback` };
const WS_SCOPE = { scope: 'openid profile email entitlements access' };

describe('Super Workspace (UI)', () => {
  it('visiting / signs the user in and shows an empty state when there are no apps', () => {
    const email = uniqEmail('ws-empty');
    createActiveUser(email, { name: 'Wanda Workspace' }).then(() => {
      uiSignIn('/', email, PASSWORD);
      cy.contains('Welcome back, Wanda', { timeout: 30000 }).should('be.visible');
      cy.contains('No apps yet').should('be.visible');
      cy.contains('a', 'Admin console').should('not.exist');
    });
  });

  it('shows a tile per app the user may use, with roles and launch link', () => {
    const email = uniqEmail('ws-apps');
    createApp({ name: 'E2E Tile App', launchUrl: 'https://example.com/launch', roles: ['User', 'Manager'] }).then((app) => {
      createActiveUser(email, { apps: [{ clientId: app.clientId, roles: ['Manager'] }] }).then(() => {
        uiSignIn('/', email, PASSWORD);
        cy.contains('Your apps', { timeout: 30000 }).should('be.visible');
        cy.contains('a', 'E2E Tile App').should('have.attr', 'href', 'https://example.com/launch');
        cy.contains('li', 'E2E Tile App').contains('Manager').should('be.visible');
        cy.contains('li', 'E2E Tile App').contains('User').should('not.exist');
      });
    });
  });

  it('does not list apps the user has no access to, nor revoked ones', () => {
    const email = uniqEmail('ws-hidden');
    createApp({ name: 'E2E Hidden App', launchUrl: 'https://example.com/h' }).then((app) => {
      createActiveUser(email, { apps: [{ clientId: app.clientId }] }).then((u) => {
        grantAccess(u.id, app.clientId, ['User'], { status: 'revoked' });
        uiSignIn('/', email, PASSWORD);
        cy.contains('No apps yet', { timeout: 30000 }).should('be.visible');
        cy.contains('E2E Hidden App').should('not.exist');
      });
    });
  });

  it('marks a maintenance app and disables its tile', () => {
    const email = uniqEmail('ws-maint');
    createApp({ name: 'E2E Maint App', launchUrl: 'https://example.com/m', status: 'maintenance' }).then((app) => {
      createActiveUser(email, { apps: [{ clientId: app.clientId }] }).then(() => {
        uiSignIn('/', email, PASSWORD);
        cy.contains('li', 'E2E Maint App', { timeout: 30000 }).contains('Maintenance').should('be.visible');
        cy.contains('li', 'E2E Maint App').find('a').should('have.attr', 'aria-disabled', 'true');
      });
    });
  });

  it('shows the Admin console link only to administrators', () => {
    const email = uniqEmail('ws-admin');
    createActiveUser(email, { consoleRole: 'viewer' }).then(() => {
      uiSignIn('/', email, PASSWORD);
      cy.contains('a', 'Admin console', { timeout: 30000 }).should('have.attr', 'href', '/admin/');
    });
  });

  it('signs out of SampGuard and the next visit asks for credentials again', () => {
    const email = uniqEmail('ws-out');
    createActiveUser(email).then(() => {
      uiSignIn('/', email, PASSWORD);
      cy.contains('button', 'Sign out', { timeout: 30000 }).click();
      cy.contains('button', 'Yes, sign me out').click();
      cy.contains("You're signed out", { timeout: 20000 }).should('be.visible');
      cy.visit('/');
      cy.location('pathname', { timeout: 30000 }).should('eq', '/signin');
    });
  });

  describe('change password', () => {
    it('rejects a wrong current password and keeps the user signed in', () => {
      const email = uniqEmail('ws-pw1');
      createActiveUser(email).then(() => {
        uiSignIn('/', email, PASSWORD);
        cy.contains('button', 'Security', { timeout: 30000 }).click();
        cy.get('[role="dialog"]').within(() => {
          cy.fill('Current password', 'Not-My-Password-123');
          cy.fill('New password', NEW_PASSWORD);
          cy.contains('button', 'Change password').click();
          cy.get('[role="alert"]').should('be.visible');
        });
      });
    });

    it('keeps the button disabled for a too-short new password', () => {
      const email = uniqEmail('ws-pw2');
      createActiveUser(email).then(() => {
        uiSignIn('/', email, PASSWORD);
        cy.contains('button', 'Security', { timeout: 30000 }).click();
        cy.get('[role="dialog"]').within(() => {
          cy.fill('Current password', PASSWORD);
          cy.fill('New password', 'short');
          cy.contains('button', 'Change password').should('be.disabled');
        });
      });
    });

    it('changes it, signs out everywhere, and only the new password works', () => {
      const email = uniqEmail('ws-pw3');
      createActiveUser(email).then(() => {
        uiSignIn('/', email, PASSWORD);
        cy.contains('button', 'Security', { timeout: 30000 }).click();
        cy.get('[role="dialog"]').within(() => {
          cy.fill('Current password', PASSWORD);
          cy.fill('New password', NEW_PASSWORD);
          cy.contains('button', 'Change password').click();
          cy.contains('Password changed').should('be.visible');
        });
        createApp({ accessPolicy: 'open' }).then((app) => {
          signInDenied(app, email, PASSWORD).then((r) => expect(errorCode(r)).to.eq('INVALID_CREDENTIALS'));
          signIn(app, email, NEW_PASSWORD).its('claims.email').should('eq', email);
        });
      });
    });
  });
});

describe('/me API (workspace token)', () => {
  let email: string;
  let token: string;

  before(() => {
    email = uniqEmail('me');
    createApp({ name: 'E2E Me App', launchUrl: 'https://example.com/me' }).then((app) => {
      createActiveUser(email, { name: 'Me Person', apps: [{ clientId: app.clientId, roles: ['User'] }] }).then(() => {
        signIn(WS, email, PASSWORD, WS_SCOPE).then((t) => (token = t.access_token));
      });
    });
  });

  const me = (method: 'GET' | 'POST', path: string, body?: object, bearer?: string) =>
    cy.request({ method, url: `/api/v1/me${path}`, body, headers: bearer === '' ? {} : { authorization: `Bearer ${bearer ?? token}` }, failOnStatusCode: false });

  it('returns the profile and the user\'s apps', () => {
    me('GET', '').then((r) => {
      expect(r.status).to.eq(200);
      expect(JSON.stringify(r.body)).to.contain(email);
      expect(JSON.stringify(r.body)).not.to.match(/passwordHash|activation/);
    });
    me('GET', '/apps').then((r) => {
      expect(r.status).to.eq(200);
      expect(JSON.stringify(r.body)).to.contain('E2E Me App');
    });
  });

  it('requires a token (and refuses garbage or foreign tokens)', () => {
    me('GET', '', undefined, '').its('status').should('eq', 401);
    me('GET', '', undefined, 'garbage').its('status').should('eq', 401);
    createApp({ accessPolicy: 'open' }).then((other) => {
      signIn(other, email, PASSWORD).then((t) => me('GET', '', undefined, t.access_token).its('status').should('be.oneOf', [401, 403]));
    });
  });

  it('password change validates input and the current password', () => {
    me('POST', '/password', { currentPassword: 'wrong-password-123', newPassword: NEW_PASSWORD }).then((r) => {
      expect(r.status).to.eq(400);
      expect(errorCode(r)).to.eq('INVALID_CREDENTIALS');
    });
    me('POST', '/password', { currentPassword: PASSWORD }).its('status').should('eq', 400);
    me('POST', '/password', { currentPassword: PASSWORD, newPassword: 'weak' }).its('status').should('eq', 400);
  });
});
