import { adminGet, adminDelete, adminPatch, adminPost, createActiveUser, createApp, data, ensureIdpProvider, expectError } from '../support/api';
import { federated, federatedSignIn } from '../support/federation';
import { idp } from '../support/idp';
import { signIn, signInDenied, errorCode, type TestApp } from '../support/oidc';
import { PASSWORD, uniq, uniqEmail } from '../support/ids';

const KEY = 'e2e-idp';
const detail = (id: string) => adminGet(`/users/${id}`).then((r) => data<any>(r).user);

describe('Account linking and takeover protection', () => {
  let app: TestApp;

  before(() => {
    ensureIdpProvider(KEY);
    createApp({ accessPolicy: 'open', defaultRole: 'User' }).then((a) => (app = a));
  });
  beforeEach(() => {
    idp.reset();
    ensureIdpProvider(KEY, { settings: { trustEmail: false } });
  });

  it('a VERIFIED provider email links to the existing password user (same account, both logins work)', () => {
    const email = uniqEmail('link');
    createActiveUser(email).then((u) => {
      idp.profile({ sub: uniq('s'), email, email_verified: true });
      federatedSignIn(app, KEY).then((t) => {
        expect(t.claims.sub).to.eq(u.id);
        detail(u.id).then((d) => {
          expect(d.identities.map((i: any) => i.provider)).to.include(KEY);
          expect(d.hasPassword).to.eq(true);
        });
      });
      signIn(app, email, PASSWORD).its('claims.sub').should('eq', u.id);
    });
  });

  it('an UNVERIFIED provider email never takes over an existing account (ACCOUNT_EXISTS)', () => {
    const email = uniqEmail('victim');
    createActiveUser(email).then((u) => {
      idp.profile({ sub: uniq('attacker'), email, email_verified: false });
      federated(app, KEY).then((r) => {
        expect(r.outcome).to.eq('signin-error');
        expect(r.error).to.eq('ACCOUNT_EXISTS');
      });
      detail(u.id).then((d) => expect(d.identities.map((i: any) => i.provider)).not.to.include(KEY));
    });
  });

  it('trustEmail on the method makes its emails count as verified', () => {
    const email = uniqEmail('trust');
    createActiveUser(email).then((u) => {
      ensureIdpProvider(KEY, { settings: { trustEmail: true } });
      idp.profile({ sub: uniq('s'), email, email_verified: false });
      federatedSignIn(app, KEY).its('claims.sub').should('eq', u.id);
    });
  });

  it('a verified login for a pending (invited) user activates the account', () => {
    const email = uniqEmail('pending');
    adminPost('/users', { email, name: 'Pending Person' }).then((r) => {
      const id = data<any>(r).id;
      idp.profile({ sub: uniq('s'), email, email_verified: true });
      federatedSignIn(app, KEY).its('claims.sub').should('eq', id);
      detail(id).then((d) => {
        expect(d.status).to.eq('active');
        expect(d.emailVerified).to.eq(true);
      });
    });
  });

  it('a disabled user cannot get in through a provider either (ACCOUNT_DISABLED)', () => {
    const email = uniqEmail('disabled');
    createActiveUser(email).then((u) => {
      adminPost(`/users/${u.id}/disable`).its('status').should('eq', 200);
      idp.profile({ sub: uniq('s'), email, email_verified: true });
      federated(app, KEY).its('error').should('eq', 'ACCOUNT_DISABLED');
    });
  });

  it('a provider-created user is disabled later → the existing identity is refused, too', () => {
    const sub = uniq('s');
    const email = uniqEmail('later');
    idp.profile({ sub, email });
    federatedSignIn(app, KEY).then((t) => {
      adminPost(`/users/${t.claims.sub}/disable`).its('status').should('eq', 200);
      federated(app, KEY).then((r) => {
        expect(r.outcome).to.eq('signin-error');
        expect(r.error).to.eq('ACCOUNT_DISABLED');
      });
      adminPost(`/users/${t.claims.sub}/enable`).its('status').should('eq', 200);
      federatedSignIn(app, KEY).its('claims.sub').should('eq', t.claims.sub);
    });
  });

  it('an account taken over by its verified owner loses unproven social logins', () => {
    // 1. A social user with an UNVERIFIED email exists (created on a provider that said so).
    const email = uniqEmail('squat');
    idp.profile({ sub: uniq('squatter'), email, email_verified: false });
    federatedSignIn(app, KEY).then((squatter) => {
      detail(squatter.claims.sub).then((d) => expect(d.emailVerified).to.eq(false));
      // 2. The real owner proves the email.
      idp.profile({ sub: uniq('owner'), email, email_verified: true });
      federatedSignIn(app, KEY).then((owner) => {
        expect(owner.claims.sub).to.eq(squatter.claims.sub);
        detail(owner.claims.sub).then((d) => {
          expect(d.emailVerified).to.eq(true);
          // Only the verified identity is left; the squatter's can no longer sign in.
          expect(d.identities).to.have.length(1);
        });
      });
    });
  });

  describe('unlinking (admin)', () => {
    it('removes a login, which then creates/uses a fresh path next time', () => {
      const email = uniqEmail('unlink');
      createActiveUser(email).then((u) => {
        const sub = uniq('s');
        idp.profile({ sub, email, email_verified: true });
        federatedSignIn(app, KEY);
        adminDelete(`/users/${u.id}/identities/${KEY}/${sub}`).then((r) => expect(r.status).to.eq(200));
        detail(u.id).then((d) => expect(d.identities).to.have.length(0));
        signIn(app, email, PASSWORD).its('claims.sub').should('eq', u.id); // password still works
      });
    });

    it('refuses to remove the only way to sign in (LAST_LOGIN)', () => {
      const sub = uniq('s');
      idp.profile({ sub, email: uniqEmail('only') });
      federatedSignIn(app, KEY).then((t) => {
        adminDelete(`/users/${t.claims.sub}/identities/${KEY}/${sub}`).then((r) => expectError(r, 400, 'LAST_LOGIN'));
      });
    });

    it('404s for a login that does not exist', () => {
      const email = uniqEmail('none');
      createActiveUser(email).then((u) => adminDelete(`/users/${u.id}/identities/${KEY}/nope`).then((r) => expect(r.status).to.eq(404)));
    });
  });

  it('a user created through a provider has no password and cannot password-login', () => {
    const email = uniqEmail('nopw');
    idp.profile({ sub: uniq('s'), email });
    federatedSignIn(app, KEY).then((t) => {
      detail(t.claims.sub).then((d) => expect(d.hasPassword).to.eq(false));
      signInDenied(app, email, PASSWORD).then((r) => expect(errorCode(r)).to.eq('INVALID_CREDENTIALS'));
    });
  });

  it('removing a login method from the system removes it from apps and keeps users intact', () => {
    const key = uniq('tmp-idp').toLowerCase();
    ensureIdpProvider(key);
    createApp({ enabledProviders: [key, 'password'], accessPolicy: 'open' }).then((a) => {
      adminDelete(`/providers/${key}`).then((r) => expect(r.status).to.eq(200));
      adminGet(`/applications/${a.id}`).then((r) => expect(data<any>(r).enabledProviders).not.to.include(key));
    });
  });

  it('the built-in password method cannot be deleted (BUILT_IN)', () => {
    adminDelete('/providers/password').then((r) => expectError(r, 400, 'BUILT_IN'));
  });

  it('cannot switch off the last working method (LAST_METHOD)', () => {
    adminGet('/providers').then((r) => {
      const enabled = data<any[]>(r).filter((p) => p.enabled);
      // Turn everything except password off, then try password last.
      const others = enabled.filter((p) => p.key !== 'password');
      cy.wrap(others).each((p: any) => adminPatch(`/providers/${p.key}`, { enabled: false }));
      adminPatch('/providers/password', { enabled: false }).then((last) => {
        expectError(last, 400, 'LAST_METHOD');
      });
      cy.wrap(others).each((p: any) => adminPatch(`/providers/${p.key}`, { enabled: true }));
    });
  });
});
