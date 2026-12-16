import { createActiveUser, createApp } from '../support/api';
import { begin, errorCode, postLogin, signIn, type TestApp } from '../support/oidc';
import { mailbox } from '../support/mail';
import { PASSWORD, uniqEmail } from '../support/ids';

/**
 * Rate limits are counted per client IP and e-mail in Redis. These specs need E2E_REDIS_URL so they can
 * reset the counters (cy.task resetRateLimits) — otherwise they skip, because they would lock out the other specs.
 * Keep this file last in the run (alphabetical order does that) and make no assumptions about earlier counters.
 */
describe('Rate limits', function () {
  let app: TestApp;

  before(function () {
    cy.task<boolean>('redisConfigured').then((configured) => {
      if (!configured) this.skip();
    });
    createApp({ accessPolicy: 'open', defaultRole: 'User' }).then((a) => (app = a));
  });

  after(() => {
    cy.task('resetRateLimits');
  });

  describe('sign-in', () => {
    it('locks an e-mail after 10 failures — even the right password is refused — and others are unaffected', () => {
      const email = uniqEmail('lock');
      const other = uniqEmail('lock-other');
      createActiveUser(email);
      createActiveUser(other);
      cy.task('resetRateLimits');
      begin(app).then((b) => {
        for (let i = 0; i < 10; i++) {
          postLogin(b.uid, email, `Wrong-Password-Number-${i}`).its('status').should('eq', 401);
        }
        postLogin(b.uid, email, PASSWORD).then((r) => {
          expect(r.status).to.eq(429);
          expect(errorCode(r)).to.eq('RATE_LIMITED');
          expect(r.body.error.details.retryAfterSeconds).to.be.within(1, 15 * 60 + 5);
        });
        postLogin(b.uid, other, PASSWORD).its('status').should('eq', 200);
      });
    });

    it('a successful login resets the failure counter', () => {
      const email = uniqEmail('reset');
      createActiveUser(email);
      cy.task('resetRateLimits');
      for (let round = 0; round < 3; round++) {
        begin(app).then((b) => {
          for (let i = 0; i < 6; i++) postLogin(b.uid, email, `Wrong-Password-${round}-${i}`).its('status').should('eq', 401);
        });
        signIn(app, email, PASSWORD); // success zeroes the counter, so 3 x 6 failures never reach 10
      }
    });

    it('unknown e-mails are limited the same way (no hint whether the account exists)', () => {
      const ghost = uniqEmail('ghost-lock');
      cy.task('resetRateLimits');
      begin(app).then((b) => {
        for (let i = 0; i < 10; i++) postLogin(b.uid, ghost, 'Wrong-Password-Number-1').its('status').should('eq', 401);
        postLogin(b.uid, ghost, 'Wrong-Password-Number-1').then((r) => expect(r.status).to.eq(429));
      });
    });

    it('limits one IP to 50 attempts per 15 minutes across all e-mails', () => {
      cy.task('resetRateLimits');
      begin(app).then((b) => {
        for (let i = 0; i < 50; i++) postLogin(b.uid, uniqEmail(`flood${i}`), PASSWORD).its('status').should('eq', 401);
        postLogin(b.uid, uniqEmail('flood-last'), PASSWORD).then((r) => {
          expect(r.status).to.eq(429);
          expect(errorCode(r)).to.eq('RATE_LIMITED');
        });
      });
    });

    it('the sign-in page shows a clear message when limited', () => {
      const email = uniqEmail('ui-limit');
      createActiveUser(email);
      cy.task('resetRateLimits');
      begin(app).then((b) => {
        for (let i = 0; i < 10; i++) postLogin(b.uid, email, `Wrong-Password-Number-${i}`);
        cy.getCookies().then((cs) => cs.forEach((c) => cy.setCookie(c.name, c.value, { path: c.path })));
        cy.visit(`/api/v1/interaction/${b.uid}`);
        cy.fill('Email', email);
        cy.fill('Password', PASSWORD);
        cy.contains('button', 'Sign in').click();
        cy.get('[role="alert"]').should('contain', 'Too many attempts');
      });
    });
  });

  describe('sign-up and activation', () => {
    it('allows 5 sign-ups per hour per IP, then answers 429', () => {
      cy.task('resetRateLimits');
      for (let i = 0; i < 5; i++) {
        cy.request({ method: 'POST', url: '/api/v1/signup', body: { name: 'Rate Person', email: uniqEmail('rate'), website: '' } }).its('status').should('eq', 202);
      }
      cy.request({ method: 'POST', url: '/api/v1/signup', body: { name: 'Rate Person', email: uniqEmail('rate'), website: '' }, failOnStatusCode: false }).then((r) => {
        expect(r.status).to.eq(429);
        expect(r.body.error.code).to.eq('RATE_LIMITED');
      });
    });

    it('the honeypot does not bypass the limit', () => {
      cy.task('resetRateLimits');
      for (let i = 0; i < 5; i++) cy.request({ method: 'POST', url: '/api/v1/signup', body: { name: 'Bot Person', email: uniqEmail('bot'), website: 'http://spam.example' } });
      cy.request({ method: 'POST', url: '/api/v1/signup', body: { name: 'Bot Person', email: uniqEmail('bot'), website: 'http://spam.example' }, failOnStatusCode: false }).its('status').should('eq', 429);
    });

    it('limits token guessing on /activation to 30 per 15 minutes', () => {
      cy.task('resetRateLimits');
      for (let i = 0; i < 30; i++) {
        cy.request({ method: 'POST', url: '/api/v1/activation', body: { token: `guess-${i}-${'x'.repeat(30)}`, password: PASSWORD }, failOnStatusCode: false }).its('status').should('eq', 400);
      }
      cy.request({ method: 'POST', url: '/api/v1/activation', body: { token: `guess-last-${'x'.repeat(30)}`, password: PASSWORD }, failOnStatusCode: false }).its('status').should('eq', 429);
    });

    it('limits are lifted by the reset (sanity check for this suite)', () => {
      cy.task('resetRateLimits');
      const email = uniqEmail('after');
      cy.request({ method: 'POST', url: '/api/v1/signup', body: { name: 'After Reset', email, website: '' } }).its('status').should('eq', 202);
      mailbox.waitFor(email).its('subject').should('be.a', 'string');
    });
  });

  describe('federated start', () => {
    it('counts toward the same per-IP sign-in limit', () => {
      cy.task('resetRateLimits');
      begin(app).then((b) => {
        for (let i = 0; i < 50; i++) cy.request({ url: `/api/v1/interaction/${b.uid}/federated/nope-${i}`, followRedirect: false, failOnStatusCode: false });
        cy.request({ url: `/api/v1/interaction/${b.uid}/federated/nope-last`, followRedirect: false, failOnStatusCode: false }).then((r) => expect(r.status).to.eq(429));
      });
    });
  });
});
