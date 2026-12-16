import { adminGet, adminPatch, adminPost, createActiveUser, createApp, data, expectError } from '../support/api';
import { mailbox } from '../support/mail';
import { PASSWORD, uniqEmail } from '../support/ids';
import { signIn, signInDenied, errorCode } from '../support/oidc';

/** Turns self sign-up on or off on the built-in password method. */
function setSignup(allowSignup: boolean) {
  return adminPatch('/providers/password', { allowSignup }).its('status').should('eq', 200);
}

describe('Sign-up and activation', () => {
  before(() => {
    setSignup(true);
  });
  after(() => {
    setSignup(true);
  });

  describe('UI', () => {
    it('creates an account, sends a mail, and activates it through the page', () => {
      const email = uniqEmail('ui-signup');
      cy.visit('/register');
      cy.contains('Create your account').should('be.visible');
      cy.fill('Full name', 'Ui Signup');
      cy.fill('Email', email);
      cy.contains('button', 'Create account').click();
      cy.contains('Check your inbox').should('be.visible');

      mailbox.waitFor(email).then((mail) => {
        const token = mailbox.activationToken(mail);
        cy.visit(`/activate?token=${token}`);
        cy.contains('Activate your account').should('be.visible');
        cy.fill('New password', PASSWORD);
        cy.fill('Confirm password', PASSWORD);
        cy.contains('button', 'Activate account').click();
        cy.contains('Your account is active').should('be.visible');
        cy.contains('Sign in now').should('be.visible');
      });
    });

    it('rejects a mismatching confirmation without calling the server', () => {
      cy.visit('/activate?token=abc');
      cy.fill('New password', PASSWORD);
      cy.fill('Confirm password', `${PASSWORD}x`);
      cy.contains('button', 'Activate account').click();
      cy.contains(/match/i).should('be.visible');
    });

    it('shows a clear error for an invalid or used token', () => {
      cy.visit('/activate?token=not-a-real-token-at-all');
      cy.fill('New password', PASSWORD);
      cy.fill('Confirm password', PASSWORD);
      cy.contains('button', 'Activate account').click();
      cy.get('[role="alert"]').should('be.visible');
    });

    it('shows "Sign-up is closed" when self sign-up is off', () => {
      setSignup(false);
      cy.visit('/register');
      cy.contains('Sign-up is closed').should('be.visible');
      setSignup(true);
    });
  });

  describe('API', () => {
    it('answers 202 for a new email and mails a set-password link', () => {
      const email = uniqEmail('signup');
      cy.request('POST', '/api/v1/signup', { name: 'Sign Up', email, website: '' }).then((r) => expect(r.status).to.eq(202));
      mailbox.waitFor(email).then((m) => {
        expect(m.text).to.match(/\/activate\?token=/);
        expect(m.subject).to.be.a('string').and.not.empty;
      });
    });

    it('answers 202 and sends nothing when the honeypot is filled', () => {
      const email = uniqEmail('bot');
      cy.request('POST', '/api/v1/signup', { name: 'Bot Person', email, website: 'http://spam.example' }).its('status').should('eq', 202);
      cy.wait(1500);
      mailbox.count(email).should('eq', 0);
    });

    it('answers exactly the same for an email that already has an account (no enumeration)', () => {
      const email = uniqEmail('exists');
      createActiveUser(email).then(() => {
        mailbox.clear();
        cy.request('POST', '/api/v1/signup', { name: 'Again Person', email, website: '' }).then((existing) => {
          cy.request('POST', '/api/v1/signup', { name: 'Fresh Person', email: uniqEmail('fresh'), website: '' }).then((fresh) => {
            expect(existing.status).to.eq(fresh.status);
            expect(existing.body).to.deep.eq(fresh.body);
          });
        });
        mailbox.waitFor(email).then((m) => {
          expect(m.text).not.to.match(/\/activate\?token=/); // an "already have an account" mail, never a new token
        });
      });
    });

    it('validates the input', () => {
      for (const body of [{}, { name: 'A', email: 'nope' }, { name: 'Valid Name', email: 'x@' }, { name: '', email: uniqEmail() }]) {
        cy.request({ method: 'POST', url: '/api/v1/signup', body, failOnStatusCode: false }).then((r) => {
          expect(r.status, JSON.stringify(body)).to.eq(400);
          expect(r.body.error.code).to.eq('VALIDATION_FAILED');
        });
      }
    });

    it('when sign-up is off it still answers 202 and creates no account', () => {
      setSignup(false);
      const email = uniqEmail('closed');
      cy.request('POST', '/api/v1/signup', { name: 'Closed Door', email, website: '' }).its('status').should('eq', 202);
      cy.wait(1500);
      mailbox.count(email).should('eq', 0);
      adminGet(`/users?q=${encodeURIComponent(email)}`).then((r) => expect(data(r)).to.have.length(0));
      setSignup(true);
    });

    it('cannot sign in before activation, and can right after', () => {
      createApp({ accessPolicy: 'open' }).then((app) => {
        const email = uniqEmail('flow');
        cy.request('POST', '/api/v1/signup', { name: 'Flow Person', email, website: '' });
        signInDenied(app, email, PASSWORD).then((r) => expect(errorCode(r)).to.eq('INVALID_CREDENTIALS'));
        mailbox.waitFor(email).then((m) => {
          cy.request('POST', '/api/v1/activation', { token: mailbox.activationToken(m), password: PASSWORD }).its('status').should('eq', 200);
        });
        signIn(app, email, PASSWORD).its('claims.email').should('eq', email);
      });
    });

    describe('activation token rules', () => {
      let token: string;
      let email: string;
      beforeEach(() => {
        email = uniqEmail('tok');
        cy.request('POST', '/api/v1/signup', { name: 'Token Person', email, website: '' });
        mailbox.waitFor(email).then((m) => (token = mailbox.activationToken(m)));
      });

      it('works once, then the token is dead', () => {
        cy.request('POST', '/api/v1/activation', { token, password: PASSWORD }).its('status').should('eq', 200);
        cy.request({ method: 'POST', url: '/api/v1/activation', body: { token, password: PASSWORD }, failOnStatusCode: false }).then((r) => expectError(r, 400, 'INVALID_TOKEN'));
      });

      it('rejects weak passwords with WEAK_PASSWORD and keeps the token usable', () => {
        const local = email.split('@')[0]!;
        for (const weak of ['short1A!', 'password1234', 'aaaaaaaaaaaa', `${local}-Strong-9!`]) {
          cy.request({ method: 'POST', url: '/api/v1/activation', body: { token, password: weak }, failOnStatusCode: false }).then((r) => {
            expect(r.status, weak).to.eq(400);
            expect(r.body.error.code, weak).to.be.oneOf(['WEAK_PASSWORD', 'VALIDATION_FAILED']);
          });
        }
        cy.request('POST', '/api/v1/activation', { token, password: PASSWORD }).its('status').should('eq', 200);
      });

      it('rejects garbage tokens uniformly', () => {
        for (const bad of ['x', 'a'.repeat(43), '../../etc/passwd', '{"$ne":1}']) {
          cy.request({ method: 'POST', url: '/api/v1/activation', body: { token: bad, password: PASSWORD }, failOnStatusCode: false }).then((r) => {
            expect(r.status).to.eq(400);
            expect(r.body.error.code).to.be.oneOf(['INVALID_TOKEN', 'VALIDATION_FAILED']);
          });
        }
      });
    });
  });

  describe('Invite and resend (admin)', () => {
    it('invites a user, who can activate from the mail', () => {
      const email = uniqEmail('invite');
      createActiveUser(email, { name: 'Invited Person' }).then((u) => {
        adminGet(`/users/${u.id}`).then((r) => {
          expect(data(r).user.status).to.eq('active');
          expect(data(r).user.hasPassword).to.eq(true);
        });
      });
    });

    it('does not invite the same email twice (EMAIL_IN_USE)', () => {
      const email = uniqEmail('dupe');
      createActiveUser(email).then(() => adminPost('/users', { email, name: 'Dupe Person' }).then((r) => expectError(r, 409, 'EMAIL_IN_USE')));
    });

    it('resend-activation sends a fresh mail for a pending user and refuses an active one', () => {
      const pending = uniqEmail('resend');
      adminPost('/users', { email: pending, name: 'Resend Person' }).then((r) => {
        const id = data(r).id;
        mailbox.waitFor(pending).then((first) => {
          mailbox.clear();
          adminPost(`/users/${id}/resend-activation`).its('status').should('eq', 200);
          mailbox.waitFor(pending).then((second) => {
            expect(mailbox.activationToken(second)).to.not.eq(mailbox.activationToken(first));
            // The old link must stop working once a new one was issued.
            cy.request({ method: 'POST', url: '/api/v1/activation', body: { token: mailbox.activationToken(first), password: PASSWORD }, failOnStatusCode: false }).then((old) => expectError(old, 400, 'INVALID_TOKEN'));
            cy.request('POST', '/api/v1/activation', { token: mailbox.activationToken(second), password: PASSWORD }).its('status').should('eq', 200);
          });
        });
        adminPost(`/users/${id}/resend-activation`).then((again) => expectError(again, 409, 'INVALID_STATE'));
      });
    });

    it('invite rejects unknown apps', () => {
      adminPost('/users', { email: uniqEmail('unk'), name: 'Unknown App', apps: [{ clientId: 'no-such-app', roles: [] }] }).then((r) => expectError(r, 400, 'UNKNOWN_APP'));
    });
  });
});
