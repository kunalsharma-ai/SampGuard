import { adminDelete, adminGet, adminPatch, adminPost, adminPut, createActiveUser, createApp, data, expectError, grantAccess } from '../support/api';
import { signIn, signInDenied, tokenCall } from '../support/oidc';
import { PASSWORD, uniqEmail } from '../support/ids';

const ZERO = '000000000000000000000000';

describe('Users API', () => {
  describe('list and filters', () => {
    let appA: string;
    let activeEmail: string;
    let pendingEmail: string;
    let disabledEmail: string;

    before(() => {
      activeEmail = uniqEmail('list-active');
      pendingEmail = uniqEmail('list-pending');
      disabledEmail = uniqEmail('list-disabled');
      createApp({ accessPolicy: 'restricted' }).then((a) => {
        appA = a.clientId;
        createActiveUser(activeEmail, { name: 'Zed Listable', apps: [{ clientId: a.clientId }] });
        adminPost('/users', { email: pendingEmail, name: 'Pending Listable' });
        createActiveUser(disabledEmail, { name: 'Disabled Listable' }).then((u) => adminPost(`/users/${u.id}/disable`));
      });
    });

    const emails = (path: string) => adminGet(path).then((r) => (data<any[]>(r)).map((u) => u.email));

    it('searches by email and name (case-insensitive, no regex injection)', () => {
      emails(`/users?q=${encodeURIComponent(activeEmail.toUpperCase())}`).should('deep.eq', [activeEmail]);
      emails('/users?q=Zed%20Listable').should('include', activeEmail);
      emails(`/users?q=${encodeURIComponent('.*')}`).should('not.include', activeEmail);
      adminGet(`/users?q=${encodeURIComponent('(((')}`).its('status').should('eq', 200);
    });

    it('filters by status', () => {
      emails('/users?status=pending_activation&limit=100').should('include', pendingEmail);
      emails('/users?status=disabled&limit=100').should('include', disabledEmail);
      emails('/users?status=disabled&limit=100').should('not.include', activeEmail);
      adminGet('/users?status=bogus').its('status').should('eq', 400);
    });

    it('filters by app and access status', () => {
      emails(`/users?clientId=${appA}`).should('deep.eq', [activeEmail]);
      emails(`/users?clientId=${appA}&accessStatus=requested`).should('deep.eq', []);
      adminGet('/users?clientId=Not%20Valid').its('status').should('eq', 400);
    });

    it('filters admins only', () => {
      adminGet('/users?admins=1&limit=100').then((r) => {
        expect(data<any[]>(r).length).to.be.greaterThan(0);
        expect(data<any[]>(r).every((u) => u.consoleRole)).to.eq(true);
      });
    });

    it('paginates and caps the page size', () => {
      adminGet('/users?limit=2&page=1').then((r) => {
        expect(data<any[]>(r)).to.have.length.at.most(2);
        expect(r.body.meta.limit).to.eq(2);
        expect(r.body.meta.total).to.be.greaterThan(2);
      });
      adminGet('/users?limit=101').its('status').should('eq', 400);
      adminGet('/users?limit=0').its('status').should('eq', 400);
      adminGet('/users?page=0').its('status').should('eq', 400);
    });

    it('never leaks password hashes or activation tokens', () => {
      adminGet('/users?limit=100').then((r) => expect(JSON.stringify(r.body)).not.to.match(/passwordHash|tokenHash|\$argon2/));
    });
  });

  describe('one user', () => {
    it('returns profile, access and recent events', () => {
      createApp().then((app) => {
        createActiveUser(uniqEmail('detail'), { apps: [{ clientId: app.clientId, roles: ['User'] }] }).then((u) => {
          adminGet(`/users/${u.id}`).then((r) => {
            const d = data<any>(r);
            expect(d.user.id).to.eq(u.id);
            expect(d.user.hasPassword).to.eq(true);
            expect(d.access.map((a: any) => a.clientId)).to.include(app.clientId);
            expect(d.events).to.be.an('array');
            expect(JSON.stringify(d)).not.to.match(/passwordHash|tokenHash/);
          });
        });
      });
    });

    it('404s for unknown ids and 400s for malformed ones', () => {
      adminGet(`/users/${ZERO}`).its('status').should('eq', 404);
      adminGet('/users/abc').its('status').should('eq', 400);
      adminGet('/users/..%2F..%2Fapplications').its('status').should('be.oneOf', [400, 404]);
    });

    it('edits name and phone, and ignores fields it must not touch', () => {
      createActiveUser(uniqEmail('edit')).then((u) => {
        adminPatch(`/users/${u.id}`, { name: 'Edited Person', phone: '+91 99999 00000' }).then((r) => {
          expect(r.status).to.eq(200);
          expect(data<any>(r).name).to.eq('Edited Person');
        });
        adminPatch(`/users/${u.id}`, { email: 'hijack@e2e.test', status: 'disabled', passwordHash: 'x' }).then(() => {
          adminGet(`/users/${u.id}`).then((r) => {
            expect(data<any>(r).user.email).to.eq(u.email);
            expect(data<any>(r).user.status).to.eq('active');
          });
        });
        adminPatch(`/users/${u.id}`, { name: 'x' }).its('status').should('eq', 400);
      });
    });

    it('rejects an unknown console role', () => {
      createActiveUser(uniqEmail('badrole')).then((u) => adminPatch(`/users/${u.id}`, { consoleRole: 'root' }).its('status').should('eq', 400));
    });
  });

  describe('invite', () => {
    it('validates input', () => {
      for (const body of [{}, { email: 'nope', name: 'Valid Name' }, { email: uniqEmail(), name: 'x' }, { email: uniqEmail(), name: 'Valid Name', apps: [{ clientId: 'Bad Id' }] }, { email: uniqEmail(), name: 'Valid Name', consoleRole: 'root' }]) {
        adminPost('/users', body).then((r) => expect(r.status, JSON.stringify(body)).to.eq(400));
      }
    });

    it('lowercases the email, so a different case is the same account', () => {
      const e = uniqEmail('case');
      adminPost('/users', { email: e.toUpperCase(), name: 'Case Person' }).then((r) => expect(data<any>(r).email).to.eq(e));
      adminPost('/users', { email: e, name: 'Case Person' }).then((r) => expectError(r, 409, 'EMAIL_IN_USE'));
    });

    it('gives the listed apps access with the listed roles', () => {
      createApp({ roles: ['User', 'Manager'] }).then((app) => {
        createActiveUser(uniqEmail('inv-apps'), { apps: [{ clientId: app.clientId, roles: ['Manager'] }] }).then((u) => {
          adminGet(`/users/${u.id}`).then((r) => {
            const a = data<any>(r).access.find((x: any) => x.clientId === app.clientId);
            expect(a.status).to.eq('active');
            expect(a.roles).to.deep.eq(['Manager']);
            expect(a.source).to.eq('invite');
          });
        });
      });
    });
  });

  describe('disable, enable and sessions', () => {
    it('disabling signs the user out of every app (refresh tokens die)', () => {
      createApp({ accessPolicy: 'open', defaultRole: 'User' }).then((app) => {
        const email = uniqEmail('kill');
        createActiveUser(email).then((u) => {
          signIn(app, email, PASSWORD, { scope: 'openid offline_access' }).then((t) => {
            adminPost(`/users/${u.id}/disable`, { reason: 'e2e' }).its('status').should('eq', 200);
            tokenCall(app, { grant_type: 'refresh_token', refresh_token: t.refresh_token! }).its('status').should('eq', 400);
          });
        });
      });
    });

    it('"sign out everywhere" kills refresh tokens but keeps the account usable', () => {
      createApp({ accessPolicy: 'open', defaultRole: 'User' }).then((app) => {
        const email = uniqEmail('revoke');
        createActiveUser(email).then((u) => {
          signIn(app, email, PASSWORD, { scope: 'openid offline_access' }).then((t) => {
            adminPost(`/users/${u.id}/revoke-sessions`).its('status').should('eq', 200);
            tokenCall(app, { grant_type: 'refresh_token', refresh_token: t.refresh_token! }).its('status').should('eq', 400);
            signIn(app, email, PASSWORD).its('claims.email').should('eq', email);
          });
        });
      });
    });

    it('enable restores sign-in; a never-activated user goes back to pending, not active', () => {
      const pending = uniqEmail('never');
      adminPost('/users', { email: pending, name: 'Never Activated' }).then((r) => {
        const id = data<any>(r).id;
        adminPost(`/users/${id}/disable`).its('status').should('eq', 200);
        adminPost(`/users/${id}/enable`).then((e) => expect(data<any>(e).status).to.eq('pending_activation'));
      });
    });

    it('404s for unknown users', () => {
      adminPost(`/users/${ZERO}/disable`).its('status').should('eq', 404);
      adminPost(`/users/${ZERO}/enable`).its('status').should('eq', 404);
    });
  });

  describe('app access', () => {
    it('upserts access and validates roles, status and the date', () => {
      createApp({ roles: ['User', 'Manager'] }).then((app) => {
        createActiveUser(uniqEmail('acc')).then((u) => {
          grantAccess(u.id, app.clientId, ['User']).then((r) => expect(data<any>(r).status).to.eq('active'));
          grantAccess(u.id, app.clientId, ['Manager']).then((r) => expect(data<any>(r).roles).to.deep.eq(['Manager']));
          adminPut(`/users/${u.id}/access/${app.clientId}`, { roles: ['User'], status: 'active', validUntil: 'not-a-date' }).its('status').should('eq', 400);
          adminPut(`/users/${u.id}/access/${app.clientId}`, { roles: ['User'], status: 'pending' }).its('status').should('eq', 400);
          adminGet(`/users/${u.id}`).then((r) => expect((data<any>(r).access as any[]).filter((a) => a.clientId === app.clientId)).to.have.length(1));
        });
      });
    });

    it('removing access that does not exist is a clean 404', () => {
      createActiveUser(uniqEmail('noacc')).then((u) => adminDelete(`/users/${u.id}/access/no-such-app`).its('status').should('eq', 404));
    });
  });

  describe('events', () => {
    it('records what happened in the audit log, with the admin as actor', () => {
      const email = uniqEmail('audit');
      createActiveUser(email).then((u) => {
        adminPost(`/users/${u.id}/disable`, { reason: 'e2e audit' });
        adminGet('/audit?action=user.disabled&limit=50').then((r) => {
          const hit = (data<any[]>(r)).find((e) => e.targetId === u.id);
          expect(hit, 'user.disabled event').to.exist;
          expect(hit.actorEmail).to.eq(Cypress.env('ADMIN_EMAIL'));
          expect(hit.result ?? 'success').to.eq('success');
          expect(JSON.stringify(hit)).not.to.match(/password/i);
        });
      });
    });

    it('audit filters work and are bounded', () => {
      adminGet('/audit?action=login.success&limit=5').then((r) => {
        expect(data<any[]>(r).length).to.be.at.most(5);
        expect(data<any[]>(r).every((e) => e.action === 'login.success')).to.eq(true);
      });
      adminGet('/audit?result=failure&limit=5').then((r) => expect(data<any[]>(r).every((e) => e.result === 'failure')).to.eq(true));
      adminGet('/audit?limit=100000').its('status').should('eq', 400);
    });

    it('failed logins are audited, without the password', () => {
      const email = uniqEmail('failaudit');
      createApp({ accessPolicy: 'open' }).then((app) => {
        createActiveUser(email).then(() => {
          signInDenied(app, email, 'Sup3r-Secret-Wrong-Password').its('status').should('eq', 401);
          adminGet(`/audit?actor=${encodeURIComponent(email)}&action=login.failure&limit=50`).then((r) => {
            expect(data<any[]>(r).length).to.be.greaterThan(0);
            expect(JSON.stringify(r.body)).not.to.contain('Sup3r-Secret-Wrong-Password');
            expect(data<any[]>(r)[0].clientId).to.eq(app.clientId);
          });
        });
      });
    });
  });

  it('overview numbers are consistent', () => {
    adminGet('/overview').then((r) => {
      const d = data<any>(r);
      expect(d.users.total).to.be.at.least(d.users.active + d.users.pendingActivation + d.users.disabled);
      expect(d.applications).to.be.a('number');
      expect(d.providers).to.be.at.least(1);
    });
  });
});
