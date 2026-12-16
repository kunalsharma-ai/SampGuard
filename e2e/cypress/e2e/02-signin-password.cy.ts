import { createApp, createActiveUser, adminPost, expectError, adminPatch, ensureIdpProvider } from '../support/api';
import { begin, errorCode, postLogin, signIn, signInDenied, type TestApp } from '../support/oidc';
import { PASSWORD, uniqEmail } from '../support/ids';

describe('Password sign-in (UI)', () => {
  let app: TestApp;
  let email: string;

  before(() => {
    email = uniqEmail('signin');
    createApp({ accessPolicy: 'restricted', name: 'E2E Billing' }).then((a) => {
      app = a;
      createActiveUser(email, { name: 'Sign In Person', apps: [{ clientId: a.clientId, roles: ['User'] }] });
    });
  });

  const openSignIn = () =>
    begin(app).then((b) => {
      // The browser needs the same cookies as the request that created the interaction.
      cy.getCookies().then((cookies) => cookies.forEach((c) => cy.setCookie(c.name, c.value, { path: c.path, httpOnly: c.httpOnly })));
      cy.visit(`/api/v1/interaction/${b.uid}`);
      return b;
    });

  it('shows the app name and the form', () => {
    openSignIn();
    cy.location('pathname').should('eq', '/signin');
    cy.contains('Sign in').should('be.visible');
    cy.contains('E2E Billing').should('be.visible');
    cy.field('Email').should('be.visible');
    cy.field('Password').should('have.attr', 'type', 'password');
    cy.contains('button', 'Sign in').should('be.visible');
    cy.contains('a', 'Create an account').should('be.visible');
  });

  it('signs in with the right credentials and lands on the app', () => {
    openSignIn();
    cy.fill('Email', email);
    cy.fill('Password', PASSWORD);
    cy.contains('button', 'Sign in').click();
    cy.location('pathname', { timeout: 20000 }).should('contain', '/e2e-rp/');
    cy.location('search').should('match', /code=/).and('match', /state=/);
  });

  it('shows one generic error for a wrong password', () => {
    openSignIn();
    cy.fill('Email', email);
    cy.fill('Password', 'Totally-Wrong-Password-1');
    cy.contains('button', 'Sign in').click();
    cy.get('[role="alert"]').should('contain', 'Incorrect email or password');
    cy.location('pathname').should('eq', '/signin');
  });

  it('shows the very same error for an unknown email (no account enumeration)', () => {
    openSignIn();
    cy.fill('Email', uniqEmail('ghost'));
    cy.fill('Password', PASSWORD);
    cy.contains('button', 'Sign in').click();
    cy.get('[role="alert"]').should('contain', 'Incorrect email or password');
  });

  it('does not submit an empty or malformed form', () => {
    openSignIn();
    cy.contains('button', 'Sign in').click();
    cy.location('pathname').should('eq', '/signin');
    cy.get('[role="alert"]').should('not.contain', 'Incorrect email or password');
    cy.fill('Email', 'not-an-email');
    cy.fill('Password', PASSWORD);
    cy.contains('button', 'Sign in').click();
    cy.location('pathname').should('eq', '/signin');
  });

  it('has a Cancel button that returns an access_denied error to the app', () => {
    openSignIn();
    cy.contains('button', 'Cancel').click();
    cy.location('pathname', { timeout: 20000 }).should('contain', '/e2e-rp/');
    cy.location('search').should('contain', 'error=access_denied');
  });

  it('masks the password and keeps it out of the URL', () => {
    openSignIn();
    cy.fill('Email', email);
    cy.fill('Password', 'Totally-Wrong-Password-1');
    cy.contains('button', 'Sign in').click();
    cy.location('href').should('not.contain', 'Totally-Wrong');
  });
});

describe('Password sign-in (API)', () => {
  let app: TestApp;
  let email: string;
  let userId: string;

  before(() => {
    email = uniqEmail('api');
    createApp({ accessPolicy: 'restricted' }).then((a) => {
      app = a;
      createActiveUser(email, { apps: [{ clientId: a.clientId }] }).then((u) => (userId = u.id));
    });
  });

  it('issues tokens with the expected claims', () => {
    signIn(app, email, PASSWORD).then((t) => {
      expect(t.token_type).to.eq('Bearer');
      expect(t.claims.sub).to.eq(userId);
      expect(t.claims.email).to.eq(email);
      expect(t.claims.aud).to.eq(app.clientId);
      expect(t.claims.amr).to.include('pwd');
      expect(t.access.aud).to.eq(`urn:sampguard:app:${app.clientId}`);
      expect(t.access.sub).to.eq(userId);
      expect(t.expires_in).to.be.within(60, 3600);
    });
  });

  it('treats the email case-insensitively', () => {
    signIn(app, email.toUpperCase(), PASSWORD).its('claims.email').should('eq', email);
  });

  it('wrong password, unknown user and malformed input are uniform', () => {
    signInDenied(app, email, 'Wrong-Password-Entirely-1').then((a) => {
      expect(a.status).to.eq(401);
      expect(errorCode(a)).to.eq('INVALID_CREDENTIALS');
      signInDenied(app, uniqEmail('nobody'), PASSWORD).then((b) => {
        expect(b.status).to.eq(401);
        expect(b.body.error.code).to.eq(a.body.error.code);
        expect(b.body.error.message).to.eq(a.body.error.message);
      });
    });
  });

  it('rejects missing fields and wrong types with 400 VALIDATION_FAILED', () => {
    begin(app).then((b) => {
      for (const body of [{}, { email }, { password: PASSWORD }, { email: 12, password: PASSWORD }, { email: 'nope', password: PASSWORD }]) {
        cy.request({ method: 'POST', url: `/api/v1/interaction/${b.uid}/login`, body, failOnStatusCode: false }).then((r) => {
          expect(r.status, JSON.stringify(body)).to.eq(400);
          expect(r.body.error.code).to.eq('VALIDATION_FAILED');
        });
      }
    });
  });

  it('refuses NoSQL-operator payloads as credentials', () => {
    begin(app).then((b) => {
      cy.request({ method: 'POST', url: `/api/v1/interaction/${b.uid}/login`, body: { email: { $ne: null }, password: { $ne: null } }, failOnStatusCode: false }).then((r) => {
        expect(r.status).to.be.oneOf([400, 401]);
        expect(r.body.error.code).to.be.oneOf(['VALIDATION_FAILED', 'INVALID_CREDENTIALS']);
      });
    });
  });

  it('an expired / unknown interaction uid gives INTERACTION_EXPIRED', () => {
    postLogin('this-uid-does-not-exist', email, PASSWORD).then((r) => {
      expect(r.status).to.eq(400);
      expect(errorCode(r)).to.eq('INTERACTION_EXPIRED');
    });
  });

  it('a login interaction cannot be reused after it succeeded', () => {
    begin(app).then((b) => {
      postLogin(b.uid, email, PASSWORD).its('status').should('eq', 200);
      cy.request({ url: `/oidc/auth/${b.uid}`, followRedirect: false, failOnStatusCode: false });
      postLogin(b.uid, email, PASSWORD).then((again) => expect(again.status).to.be.oneOf([400, 401, 403]));
    });
  });

  it('a disabled user can no longer sign in, and gets the same generic error', () => {
    const e = uniqEmail('disabled');
    createActiveUser(e, { apps: [{ clientId: app.clientId }] }).then((u) => {
      adminPost(`/users/${u.id}/disable`).its('status').should('eq', 200);
      signInDenied(app, e, PASSWORD).then((r) => {
        expect(r.status).to.eq(401);
        expect(errorCode(r)).to.eq('INVALID_CREDENTIALS');
      });
      adminPost(`/users/${u.id}/enable`).its('status').should('eq', 200);
      signIn(app, e, PASSWORD).its('claims.email').should('eq', e);
    });
  });

  it('a pending (not yet activated) user cannot sign in', () => {
    const e = uniqEmail('pending');
    adminPost('/users', { email: e, name: 'Pending Person', apps: [{ clientId: app.clientId }] }).its('status').should('eq', 201);
    signInDenied(app, e, PASSWORD).then((r) => {
      expect(r.status).to.eq(401);
      expect(errorCode(r)).to.eq('INVALID_CREDENTIALS');
    });
  });

  it('password sign-in can be switched off per app (METHOD_DISABLED) and back on', () => {
    ensureIdpProvider('e2e-idp').then((key) => {
      createApp({ enabledProviders: [key] }).then((other) => {
        begin(other).then((b) => postLogin(b.uid, email, PASSWORD).then((r) => expectError(r, 403, 'METHOD_DISABLED')));
        adminPatch(`/applications/${other.id}`, { enabledProviders: [] }).its('status').should('eq', 200);
        begin(other).then((b) => postLogin(b.uid, email, PASSWORD).then((r) => expect(errorCode(r)).to.not.eq('METHOD_DISABLED')));
      });
    });
  });
});
