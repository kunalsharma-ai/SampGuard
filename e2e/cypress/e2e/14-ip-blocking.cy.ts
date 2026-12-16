import { adminDelete, adminGet, adminPost, createActiveUser, createApp, data, expectError } from '../support/api';
import { errorCode, postLogin, begin, signIn, signInDenied, type TestApp } from '../support/oidc';
import { PASSWORD, uniqEmail } from '../support/ids';

/**
 * Safety: a rule with scope "all" that matches the test runner's own IP would lock the whole
 * suite out. So "all" rules are only ever created with documentation addresses (203.0.113.0/24,
 * 198.51.100.0/24, 2001:db8::/32) and the self-block guard is tested by NOT confirming it.
 */
const TEST_NET = (n: number) => `203.0.113.${n}`;
const create = (body: object) => adminPost('/ip-blocks', body);

/** The address SampGuard sees for this runner (taken from the audit log of a sign-in). */
function myIp(app: TestApp, email: string): Cypress.Chainable<string> {
  return signIn(app, email, PASSWORD).then(() =>
    adminGet(`/audit?actor=${encodeURIComponent(email)}&action=login.success&limit=1`).then((r) => {
      const ip = String(data<any[]>(r)[0].ip).replace(/^::ffff:/, '');
      expect(ip, 'client ip seen by the server').to.match(/^[0-9a-f.:]+$/i);
      return ip;
    }),
  );
}

describe('IP blocking', () => {
  let app: TestApp;
  let victim: { id: string; email: string };
  let bystander: { id: string; email: string };

  before(() => {
    createApp({ accessPolicy: 'open', defaultRole: 'User' }).then((a) => {
      app = a;
      const v = uniqEmail('ipvictim');
      const b = uniqEmail('ipbystander');
      createActiveUser(v).then((u) => (victim = { id: u.id, email: v }));
      createActiveUser(b).then((u) => (bystander = { id: u.id, email: b }));
    });
  });

  describe('rule validation', () => {
    it('refuses things that are not IPs or ranges (INVALID_IP, lists them)', () => {
      create({ entries: ['not-an-ip', '999.1.1.1', '1.2.3'], scope: 'all' }).then((r) => {
        expectError(r, 400, 'INVALID_IP');
        expect(r.body.error.details.invalid).to.have.length.greaterThan(0);
      });
    });

    it('refuses ranges that are too broad (RANGE_TOO_BROAD)', () => {
      for (const e of ['0.0.0.0/0', '10.0.0.0/7', '128.0.0.0/1', '::/0', '2001:db8::/16']) {
        create({ entries: [e], scope: 'all' }).then((r) => expectError(r, 400, 'RANGE_TOO_BROAD'));
      }
    });

    it('needs entries, a valid scope, and users for a user rule', () => {
      for (const b of [{}, { entries: [], scope: 'all' }, { entries: [TEST_NET(1)] }, { entries: [TEST_NET(1)], scope: 'galaxy' }, { entries: [TEST_NET(1)], scope: 'users', userIds: [] }, { entries: [TEST_NET(1)], scope: 'users', userIds: ['xyz'] }, { entries: [TEST_NET(1)], scope: 'all', durationHours: 0 }, { entries: [TEST_NET(1)], scope: 'all', durationHours: 1.5 }, { entries: [TEST_NET(1)], scope: 'all', durationHours: 99999 }]) {
        create(b).then((r) => expect(r.status, JSON.stringify(b)).to.eq(400));
      }
    });

    it('refuses more than 200 entries', () => {
      const many = Array.from({ length: 201 }, (_, i) => `198.51.100.${i % 250}/32`);
      create({ entries: many, scope: 'all' }).its('status').should('eq', 400);
    });

    it('refuses rules for users that do not exist (UNKNOWN_USER)', () => {
      create({ entries: [TEST_NET(2)], scope: 'users', userIds: ['000000000000000000000000'] }).then((r) => expectError(r, 400, 'UNKNOWN_USER'));
    });

    it('accepts single IPs, IPv4 and IPv6 ranges and shows them normalised', () => {
      create({ entries: [TEST_NET(3), '198.51.100.0/24', '2001:db8:1234::/48'], scope: 'users', userIds: [bystander.id], reason: 'e2e validation' }).then((r) => {
        expect(r.status).to.eq(201);
        expect(data<any>(r).entries).to.have.length(3);
        adminDelete(`/ip-blocks/${data<any>(r).id}`).its('status').should('eq', 200);
      });
    });
  });

  describe('life cycle', () => {
    it('create → listed active → removed → listed as removed; delete twice is 404', () => {
      create({ entries: [TEST_NET(10)], scope: 'users', userIds: [bystander.id], reason: 'life cycle', durationHours: 1 }).then((r) => {
        const id = data<any>(r).id;
        adminGet('/ip-blocks').then((l) => {
          const rule = data<any[]>(l).find((x) => x.id === id);
          expect(rule.status).to.eq('active');
          expect(rule.reason).to.eq('life cycle');
          expect(rule.users.map((u: any) => u.id)).to.deep.eq([bystander.id]);
          expect(new Date(rule.expiresAt).getTime()).to.be.closeTo(Date.now() + 3600_000, 120_000);
        });
        adminDelete(`/ip-blocks/${id}`).its('status').should('eq', 200);
        adminGet('/ip-blocks').then((l) => expect(data<any[]>(l).some((x) => x.id === id)).to.eq(false));
        adminGet('/ip-blocks?status=removed').then((l) => expect(data<any[]>(l).find((x) => x.id === id)?.status).to.eq('removed'));
        adminDelete(`/ip-blocks/${id}`).its('status').should('eq', 404);
      });
    });

    it('the list can be filtered by user and rejects a bad filter', () => {
      create({ entries: [TEST_NET(11)], scope: 'users', userIds: [victim.id] }).then((r) => {
        const id = data<any>(r).id;
        adminGet(`/ip-blocks?userId=${victim.id}`).then((l) => expect(data<any[]>(l).some((x) => x.id === id)).to.eq(true));
        adminGet('/ip-blocks?userId=nope').its('status').should('eq', 400);
        adminGet('/ip-blocks?status=weird').its('status').should('eq', 400);
        adminDelete(`/ip-blocks/${id}`);
      });
    });

    it('is written to the audit log', () => {
      create({ entries: [TEST_NET(12)], scope: 'users', userIds: [bystander.id], reason: 'audit me' }).then((r) => {
        const id = data<any>(r).id;
        adminGet('/audit?action=ip_block.created&limit=20').then((a) => expect(data<any[]>(a).some((e) => e.targetId === id)).to.eq(true));
        adminDelete(`/ip-blocks/${id}`);
      });
    });
  });

  describe('enforcement', () => {
    it('blocks only the chosen user from the chosen IP, and lifting the rule restores access', () => {
      myIp(app, bystander.email).then((ip) => {
        create({ entries: [ip], scope: 'users', userIds: [victim.id], reason: 'e2e enforcement' }).then((r) => {
          expect(r.status, JSON.stringify(r.body)).to.eq(201);
          const id = data<any>(r).id;

          signInDenied(app, victim.email, PASSWORD).then((res) => {
            expectError(res, 403, 'IP_BLOCKED');
            expect(res.body.error.message).to.be.a('string').and.not.contain(ip); // does not echo internals
          });
          // Wrong password from a blocked IP is also blocked (no password guessing behind the block).
          signInDenied(app, victim.email, 'Wrong-Password-Entirely-1').then((res) => expect(errorCode(res)).to.eq('IP_BLOCKED'));
          // Somebody else from the same IP is fine.
          signIn(app, bystander.email, PASSWORD).its('claims.email').should('eq', bystander.email);
          // The block is visible in the audit log.
          adminGet(`/audit?actor=${encodeURIComponent(victim.email)}&action=login.ip_blocked&limit=5`).then((a) => expect(data<any[]>(a).length).to.be.greaterThan(0));
          // The rule counts its hits.
          adminGet('/ip-blocks').then((l) => expect(data<any[]>(l).find((x) => x.id === id).hits).to.be.greaterThan(0));

          adminDelete(`/ip-blocks/${id}`).its('status').should('eq', 200);
          signIn(app, victim.email, PASSWORD).its('claims.email').should('eq', victim.email);
        });
      });
    });

    it('a range containing the IP blocks too (CIDR match), another range does not', () => {
      myIp(app, bystander.email).then((ip) => {
        const v4 = /^\d+\.\d+\.\d+\.\d+$/.test(ip);
        const range = v4 ? `${ip.split('.').slice(0, 2).join('.')}.0.0/16` : `${ip.split(':').slice(0, 3).join(':')}::/48`;
        create({ entries: ['198.51.100.0/24', range], scope: 'users', userIds: [victim.id] }).then((r) => {
          const id = data<any>(r).id;
          signInDenied(app, victim.email, PASSWORD).then((res) => expect(errorCode(res)).to.eq('IP_BLOCKED'));
          adminDelete(`/ip-blocks/${id}`);
        });
        create({ entries: ['198.51.100.0/24'], scope: 'users', userIds: [victim.id] }).then((r) => {
          const id = data<any>(r).id;
          signIn(app, victim.email, PASSWORD).its('claims.email').should('eq', victim.email);
          adminDelete(`/ip-blocks/${id}`);
        });
      });
    });

    it('revokeSessions signs the user out of every app when the rule is created', () => {
      const email = uniqEmail('ip-revoke');
      createActiveUser(email).then((u) => {
        signIn(app, email, PASSWORD, { scope: 'openid offline_access' }).then((t) => {
          create({ entries: [TEST_NET(20)], scope: 'users', userIds: [u.id], revokeSessions: true }).then((r) => {
            expect(data<any>(r).revokedSessions).to.be.greaterThan(0);
            adminDelete(`/ip-blocks/${data<any>(r).id}`);
          });
          cy.request({ method: 'POST', url: '/oidc/token', form: true, body: { grant_type: 'refresh_token', refresh_token: t.refresh_token!, client_id: app.clientId }, headers: { authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}` }, failOnStatusCode: false }).its('status').should('eq', 400);
        });
      });
    });
  });

  describe('lock-out protection', () => {
    it('a rule that matches the admin\'s own IP is refused until confirmed (SELF_BLOCK), and nothing is created', () => {
      myIp(app, bystander.email).then((ip) => {
        adminGet('/ip-blocks?status=all').then((before) => {
          const count = data<any[]>(before).length;
          create({ entries: [ip], scope: 'all', reason: 'must not be created' }).then((r) => {
            expectError(r, 409, 'SELF_BLOCK');
            expect(r.body.error.details.ip).to.be.a('string');
          });
          adminGet('/ip-blocks?status=all').then((after) => expect(data<any[]>(after).length).to.eq(count));
        });
      });
    });

    it('a documentation-range rule for everyone does not affect normal sign-in', () => {
      create({ entries: ['198.51.100.0/24'], scope: 'all', reason: 'e2e all-scope sanity' }).then((r) => {
        expect(r.status).to.eq(201);
        signIn(app, bystander.email, PASSWORD).its('claims.email').should('eq', bystander.email);
        cy.request('/api/v1/public-config').its('status').should('eq', 200);
        adminDelete(`/ip-blocks/${data<any>(r).id}`);
      });
    });
  });

  describe('recent IPs', () => {
    it('lists the IPs a user signed in from', () => {
      myIp(app, bystander.email).then((ip) => {
        adminGet(`/ip-blocks/recent-ips?userIds=${bystander.id}`).then((r) => {
          expect(data<any[]>(r).map((x) => x.ip)).to.include(ip);
        });
      });
    });

    it('validates its input', () => {
      adminGet('/ip-blocks/recent-ips').its('status').should('eq', 400);
      adminGet('/ip-blocks/recent-ips?userIds=nope').its('status').should('eq', 400);
    });
  });

  it('the interaction pages still load while a user-scoped rule exists (no global side effects)', () => {
    create({ entries: [TEST_NET(30)], scope: 'users', userIds: [victim.id] }).then((r) => {
      begin(app).then((b) => postLogin(b.uid, bystander.email, PASSWORD).its('status').should('eq', 200));
      adminDelete(`/ip-blocks/${data<any>(r).id}`);
    });
  });
});
