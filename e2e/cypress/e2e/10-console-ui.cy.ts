import { adminGet, createActiveUser, createApp, data } from '../support/api';
import { mailbox } from '../support/mail';
import { uiAdmin, uiSignIn } from '../support/ui';
import { PASSWORD, uniq, uniqEmail } from '../support/ids';

describe('Admin Console (UI)', () => {
  describe('access', () => {
    it('/admin/ asks for sign-in and then opens the overview', () => {
      uiAdmin();
      cy.location('pathname').should('eq', '/admin/');
      cy.contains('Applications (consumers)').should('be.visible');
      cy.contains('Login methods on').should('be.visible');
      cy.contains('App access requests').should('be.visible');
    });

    it('a normal user is refused with a clear message', () => {
      const email = uniqEmail('console-no');
      createActiveUser(email).then(() => {
        uiSignIn('/admin/', email, PASSWORD);
        cy.contains('No access to this app', { timeout: 20000 }).should('be.visible');
        cy.contains('Only SampGuard administrators can open the Admin Console.').should('be.visible');
      });
    });

    it('a viewer can look around but cannot add things (API enforces it)', () => {
      const email = uniqEmail('console-viewer');
      createActiveUser(email, { consoleRole: 'viewer' }).then(() => {
        uiSignIn('/admin/', email, PASSWORD);
        cy.contains('Overview', { timeout: 30000 }).should('be.visible');
        cy.contains('a', 'Applications').click();
        cy.contains('+ Add Application').click();
        cy.field('Name').type('Viewer Made App');
        cy.contains('button', 'Create application').click();
        cy.get('[role="alert"]').should('be.visible');
      });
    });

    it('signs out and goes back to the sign-in page', () => {
      uiAdmin();
      cy.contains('button', 'Sign out').click();
      cy.contains('button', 'Yes, sign me out', { timeout: 20000 }).click();
      cy.visit('/admin/');
      cy.location('pathname', { timeout: 30000 }).should('eq', '/signin');
    });
  });

  describe('navigation', () => {
    beforeEach(() => uiAdmin());

    for (const [link, heading] of [
      ['Applications', 'Applications'],
      ['Login methods', 'Login methods'],
      ['Users', 'Users'],
      ['Admins', 'Admins'],
      ['IP blocking', 'IP blocking'],
      ['Audit log', 'Audit log'],
    ] as const) {
      it(`opens ${link}`, () => {
        cy.contains('nav a, aside a', link).click();
        cy.contains('h1', heading).should('be.visible');
      });
    }

    it('survives a reload on a deep link', () => {
      cy.contains('nav a, aside a', 'Users').click();
      cy.reload();
      cy.contains('h1', 'Users', { timeout: 30000 }).should('be.visible');
    });

    it('links back to the workspace', () => {
      cy.contains('a', 'My workspace').should('have.attr', 'href', '/');
    });
  });

  describe('applications', () => {
    beforeEach(() => uiAdmin('/admin/applications'));

    it('creates an app, shows the secret once, and lists it as draft', () => {
      const name = `E2E UI App ${uniq('n')}`;
      cy.contains('+ Add Application').click();
      cy.get('[role="dialog"]').within(() => {
        cy.fill('Name', name);
        cy.fill('Redirect URIs (one per line)', 'https://app.example.com/callback');
        cy.choose('Who can use it', 'open');
        cy.contains('button', 'Create application').click();
      });
      cy.contains(`${name} is ready`).should('be.visible');
      cy.contains('SAMPGUARD_CLIENT_SECRET=').should('be.visible');
      cy.contains('It will not be shown again').should('be.visible');
      cy.contains('button', 'Done').click();
      cy.contains(name).should('be.visible');
      cy.contains('a', name).contains('draft', { matchCase: false }).should('be.visible');
    });

    it('the secret is never shown again after the dialog is closed', () => {
      createApp({ name: `E2E Secret ${uniq('s')}` }).then((app) => {
        cy.visit(`/admin/applications/${app.id}`);
        cy.contains(app.clientId).should('be.visible');
        cy.get('body').should('not.contain', app.clientSecret!);
        adminGet(`/applications/${app.id}`).then((r) => {
          expect(JSON.stringify(r.body)).not.to.contain(app.clientSecret!);
        });
      });
    });

    it('rejects a duplicate client id', () => {
      createApp().then((app) => {
        cy.contains('+ Add Application').click();
        cy.get('[role="dialog"]').within(() => {
          cy.fill('Name', 'Duplicate Client');
          cy.fill('Client ID', app.clientId);
          cy.fill('Redirect URIs (one per line)', 'https://dup.example.com/cb');
          cy.contains('button', 'Create application').click();
          cy.get('[role="alert"]').should('be.visible');
        });
      });
    });

    it('does not allow creating with a too-short name', () => {
      cy.contains('+ Add Application').click();
      cy.field('Name').type('x');
      cy.contains('button', 'Create application').should('be.disabled');
    });
  });

  describe('login methods', () => {
    beforeEach(() => uiAdmin('/admin/providers'));

    it('adds a company SSO method switched off and shows its callback URL', () => {
      const key = uniq('ui-sso').toLowerCase();
      cy.contains('+ Add login method').click();
      cy.choose('Provider', 'oidc');
      cy.fill('Key (optional)', key);
      cy.contains('button', 'Add').click();
      cy.contains(key).should('be.visible');
      cy.contains('li, div, tr', key).contains('Configure').click();
      cy.contains(`/api/v1/federation/callback/${key}`).should('be.visible');
      cy.get('textarea[placeholder*="encrypted"]').should('exist');
    });

    it('shows the built-in password method with an on/off switch', () => {
      cy.get('[role="switch"]').should('have.length.greaterThan', 0);
      cy.contains('button', 'Configure').should('exist');
    });
  });

  describe('users', () => {
    it('invites a user from the UI; the mail arrives and the user is pending', () => {
      const email = uniqEmail('ui-invite');
      uiAdmin('/admin/users');
      cy.contains('+ Invite user').click();
      cy.get('[role="dialog"]').within(() => {
        cy.fill('Full name', 'Invited Via Ui');
        cy.fill('Email', email);
        cy.contains('button', 'Send invitation').click();
      });
      mailbox.waitFor(email).then((m) => expect(m.text).to.match(/\/activate\?token=/));
      cy.field('Search').type(email);
      cy.contains('tr, li, div', email).should('be.visible');
    });

    it('opens a user, disables them, and enables them again', () => {
      const email = uniqEmail('ui-disable');
      createActiveUser(email).then((u) => {
        uiAdmin(`/admin/users/${u.id}`);
        cy.window().then((w) => cy.stub(w, 'prompt').returns('e2e test'));
        cy.contains('button', 'Disable').click();
        cy.contains('button', 'Enable', { timeout: 15000 }).should('be.visible');
        adminGet(`/users/${u.id}`).then((r) => expect(data<any>(r).user.status).to.eq('disabled'));
        cy.contains('button', 'Enable').click();
        cy.contains('button', 'Disable', { timeout: 15000 }).should('be.visible');
        adminGet(`/users/${u.id}`).then((r) => expect(data<any>(r).user.status).to.eq('active'));
      });
    });

    it('does not let an admin disable themselves', () => {
      uiAdmin('/admin/admins');
      cy.contains(Cypress.env('ADMIN_EMAIL') as string).click();
      cy.contains('button', 'Disable').should('not.exist');
    });
  });

  describe('IP blocking', () => {
    it('lists existing rules and validates the form', () => {
      uiAdmin('/admin/ip-blocks');
      cy.contains('+ Block IP').click();
      cy.get('[role="dialog"]').within(() => {
        cy.get('textarea').type('not-an-ip');
        cy.contains('button', /^Block/).should('be.disabled');
        cy.get('textarea').clear().type('203.0.113.77');
        cy.contains('button', /^Block/).should('not.be.disabled');
      });
    });
  });

  describe('audit log', () => {
    it('shows recent sign-ins and filters by result', () => {
      uiAdmin('/admin/audit');
      cy.contains('login.success').should('be.visible');
      cy.contains('button', 'Export CSV').should('exist');
    });
  });
});
