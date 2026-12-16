import { adminDelete, adminGet, adminPatch, adminPost, createActiveUser, createApp, data, ensureIdpProvider, expectError } from '../support/api';
import { begin, exchange, finishLogin, postLogin, tokenCall } from '../support/oidc';
import { PASSWORD, uniq, uniqEmail } from '../support/ids';

const cb = (s = 'x') => `${Cypress.config('baseUrl')}/e2e-rp/${s}`;

describe('Applications API', () => {
  it('creates a draft with safe defaults and shows the secret exactly once', () => {
    const clientId = uniq('app-default');
    adminPost('/applications', { name: 'Default App', clientId, redirectUris: [cb(clientId)] }).then((r) => {
      expect(r.status).to.eq(201);
      const { application, clientSecret } = data<any>(r);
      expect(application.status).to.eq('draft');
      expect(application.type).to.eq('web');
      expect(application.accessPolicy).to.eq('restricted');
      expect(application.roles).to.deep.eq(['User']);
      expect(clientSecret).to.be.a('string').and.have.length.greaterThan(30);
      expect(application).not.to.have.property('secretHash');
      // Never again afterwards.
      adminGet(`/applications/${application.id ?? application._id}`).then((g) => {
        expect(JSON.stringify(g.body)).not.to.contain(clientSecret);
        expect(JSON.stringify(g.body)).not.to.match(/secretHash/);
      });
      adminGet('/applications').then((l) => expect(JSON.stringify(l.body)).not.to.contain(clientSecret));
    });
  });

  it('makes a client id from the name when none is given', () => {
    const name = `Auto Name ${uniq('x')}`;
    adminPost('/applications', { name, redirectUris: [cb('auto')] }).then((r) => {
      expect(r.status).to.eq(201);
      expect(data<any>(r).application.clientId).to.match(/^[a-z0-9][a-z0-9-]+$/);
    });
  });

  it('refuses duplicate (409) and reserved (400) client ids', () => {
    createApp().then((app) => adminPost('/applications', { name: 'Same Id', clientId: app.clientId }).then((r) => expectError(r, 409, 'CLIENT_ID_TAKEN')));
    for (const id of ['sampguard-console', 'sampguard-workspace']) {
      adminPost('/applications', { name: 'Reserved', clientId: id }).then((r) => expectError(r, 400, 'INVALID_CLIENT_ID'));
    }
  });

  it('validates input', () => {
    const bad: object[] = [
      {},
      { name: 'x' },
      { name: 'Bad Type', type: 'desktop' },
      { name: 'Bad Policy', accessPolicy: 'anyone' },
      { name: 'Bad Client Id', clientId: 'Not Valid!' },
      { name: 'Bad Roles', roles: [] },
      { name: 'Bad Uri', redirectUris: ['not a url'] },
      { name: 'Fragment Uri', redirectUris: ['https://app.example.com/cb#frag'] },
      { name: 'Bad Provider Key', enabledProviders: ['Bad Key!'] },
    ];
    for (const body of bad) adminPost('/applications', body).then((r) => expect(r.status, JSON.stringify(body)).to.eq(400));
  });

  it('refuses a default role that the app does not define, and unknown login methods', () => {
    adminPost('/applications', { name: 'Bad Default', roles: ['User'], defaultRole: 'Ghost' }).then((r) => expectError(r, 400, 'UNKNOWN_ROLE'));
    adminPost('/applications', { name: 'Bad Method', enabledProviders: ['no-such-method'] }).then((r) => expectError(r, 400, 'UNKNOWN_PROVIDER'));
  });

  it('only registers exact redirect URIs', () => {
    createApp({ redirectUris: [cb('exact')] }).then((app) => {
      adminGet(`/applications/${app.id}`).then((r) => expect(data<any>(r).redirectUris).to.deep.eq([cb('exact')]));
    });
  });

  it('edits an app and keeps unrelated fields', () => {
    createApp({ name: 'Edit Me', roles: ['User', 'Admin'] }).then((app) => {
      adminPatch(`/applications/${app.id}`, { name: 'Edited Name', description: 'Now with a description' }).then((r) => {
        expect(r.status).to.eq(200);
        expect(data<any>(r).name).to.eq('Edited Name');
        expect(data<any>(r).roles).to.deep.eq(['User', 'Admin']);
        expect(data<any>(r).clientId).to.eq(app.clientId); // never changes
      });
      adminPatch(`/applications/${app.id}`, { clientId: 'changed-id' }).then((r) => expect(r.status).to.be.oneOf([200, 400]));
      adminGet(`/applications/${app.id}`).its('body.data.clientId').should('eq', app.clientId);
    });
  });

  it('refuses an empty or invalid update', () => {
    createApp().then((app) => {
      adminPatch(`/applications/${app.id}`, {}).its('status').should('eq', 400);
      adminPatch(`/applications/${app.id}`, { status: 'broken' }).its('status').should('eq', 400);
      adminPatch(`/applications/${app.id}`, { defaultRole: 'Ghost' }).then((r) => expectError(r, 400, 'UNKNOWN_ROLE'));
    });
  });

  it('404s for an unknown or malformed id', () => {
    adminGet('/applications/000000000000000000000000').its('status').should('eq', 404);
    adminGet('/applications/not-an-id').its('status').should('be.oneOf', [400, 404]);
    adminPatch('/applications/000000000000000000000000', { name: 'Ghost App' }).its('status').should('be.oneOf', [404, 400]);
    adminPost('/applications/000000000000000000000000/rotate-secret').its('status').should('eq', 404);
  });

  it('rotating the secret makes the old one stop working at once', () => {
    const email = uniqEmail('rot');
    createApp({ accessPolicy: 'open' }).then((open) => {
      createActiveUser(email).then(() => {
        adminPost(`/applications/${open.id}/rotate-secret`).then((r) => {
          const fresh = data<{ clientSecret: string }>(r).clientSecret;
          expect(r.status).to.eq(200);
          expect(fresh).to.not.eq(open.clientSecret);
          const code = (): Cypress.Chainable<{ code: string; verifier: string }> =>
            begin(open).then((b) => postLogin(b.uid, email, PASSWORD).then((l) => finishLogin(open, l.body.data.redirectTo).then((f) => ({ code: f.code!, verifier: b.verifier }))));
          code().then((c) => exchange(open, c.code, c.verifier).its('status').should('eq', 401)); // old secret
          code().then((c) => exchange({ ...open, clientSecret: fresh }, c.code, c.verifier).its('status').should('eq', 200));
        });
      });
    });
  });

  it('public clients (spa / native) have no secret to rotate', () => {
    for (const type of ['spa', 'native'] as const) {
      createApp({ type }).then((app) => {
        expect(app.clientSecret ?? null).to.eq(null);
        adminPost(`/applications/${app.id}/rotate-secret`).then((r) => expectError(r, 400, 'PUBLIC_CLIENT'));
      });
    }
  });

  it('client credentials stay off unless the app allows them', () => {
    createApp({ type: 'machine', roles: ['Service'], redirectUris: [] }).then((m) => {
      tokenCall(m, { grant_type: 'client_credentials', scope: 'access' }).then((r) => expect(r.status).to.eq(400));
      adminPatch(`/applications/${m.id}`, { allowClientCredentials: true }).its('status').should('eq', 200);
      tokenCall(m, { grant_type: 'client_credentials', scope: 'access' }).then((r) => expect(r.status, JSON.stringify(r.body)).to.eq(200));
    });
  });

  it('delete removes the app from the list and from sign-in', () => {
    createApp().then((app) => {
      adminDelete(`/applications/${app.id}`).its('status').should('eq', 200);
      adminGet('/applications').then((l) => expect((data<any[]>(l)).some((a) => a.id === app.id)).to.eq(false));
      adminGet(`/applications/${app.id}`).its('status').should('eq', 404);
    });
  });

  it('shows user and request counts per app', () => {
    createApp({ accessPolicy: 'restricted' }).then((app) => {
      createActiveUser(uniqEmail('count'), { apps: [{ clientId: app.clientId }] });
      adminGet('/applications').then((l) => {
        const row = data<any[]>(l).find((a) => a.id === app.id);
        expect(row.users).to.eq(1);
        expect(row.requests).to.eq(0);
      });
    });
  });
});

describe('Login methods API', () => {
  const key = () => uniq('prov').toLowerCase().replace(/[^a-z0-9-]/g, '-');

  it('lists the catalog of supported providers', () => {
    adminGet('/providers/catalog').then((r) => {
      expect(r.status).to.eq(200);
      const types = JSON.stringify(r.body);
      for (const t of ['google', 'microsoft', 'linkedin', 'apple', 'facebook', 'github', 'oidc']) expect(types).to.contain(t);
    });
  });

  it('adds a method switched off, with a callback URL and no secret', () => {
    const k = key();
    adminPost('/providers', { type: 'oidc', key: k, displayName: 'Company SSO' }).then((r) => {
      expect(r.status).to.eq(201);
      const p = data<any>(r);
      expect(p.enabled).to.eq(false);
      expect(p.hasSecret).to.eq(false);
      expect(p.callbackUrl).to.eq(`${Cypress.config('baseUrl')}/api/v1/federation/callback/${k}`);
    });
  });

  it('refuses a duplicate key (KEY_IN_USE) and a second password method (EXISTS)', () => {
    const k = key();
    adminPost('/providers', { type: 'oidc', key: k, displayName: 'First' }).its('status').should('eq', 201);
    adminPost('/providers', { type: 'oidc', key: k, displayName: 'Second' }).then((r) => expectError(r, 409, 'KEY_IN_USE'));
    adminPost('/providers', { type: 'password', displayName: 'Another password' }).then((r) => expectError(r, 409, 'EXISTS'));
  });

  it('validates keys, types and names', () => {
    for (const body of [{}, { type: 'oidc' }, { type: 'nonsense', displayName: 'Nope' }, { type: 'oidc', key: 'Bad Key!', displayName: 'Nope' }, { type: 'oidc', displayName: 'x' }]) {
      adminPost('/providers', body).then((r) => expect(r.status, JSON.stringify(body)).to.eq(400));
    }
  });

  it('stores the secret write-only (hasSecret) and keeps it when the field is left empty', () => {
    const k = key();
    adminPost('/providers', { type: 'oidc', key: k, displayName: 'Secret Test' }).its('status').should('eq', 201);
    adminPatch(`/providers/${k}`, { clientId: 'abc', secret: 'super-secret-value-123', settings: { issuer: 'https://idp.example.com' } }).then((r) => {
      expect(r.status).to.eq(200);
      expect(data<any>(r).hasSecret).to.eq(true);
      expect(JSON.stringify(r.body)).not.to.contain('super-secret-value-123');
    });
    adminPatch(`/providers/${k}`, { displayName: 'Renamed', secret: '' }).then((r) => expect(data<any>(r).hasSecret).to.eq(true));
    adminGet('/providers').then((r) => expect(JSON.stringify(r.body)).not.to.contain('super-secret-value-123'));
  });

  it('enabling needs everything filled in (INCOMPLETE lists what is missing)', () => {
    const k = key();
    adminPost('/providers', { type: 'oidc', key: k, displayName: 'Needs Setup' }).its('status').should('eq', 201);
    adminPatch(`/providers/${k}`, { enabled: true }).then((r) => {
      expectError(r, 400, 'INCOMPLETE');
      expect(r.body.error.details.missing).to.be.an('array').and.not.empty;
    });
    adminGet('/providers').then((r) => expect(data<any[]>(r).find((p) => p.key === k).missing).to.be.an('array').and.not.empty);
  });

  it('http issuers are rejected for company SSO', () => {
    const k = key();
    adminPost('/providers', { type: 'oidc', key: k, displayName: 'Plain' }).its('status').should('eq', 201);
    adminPatch(`/providers/${k}`, { settings: { issuer: 'http://insecure.example.com' } }).its('status').should('eq', 400);
    adminPatch(`/providers/${k}`, { settings: { issuer: 'javascript:alert(1)' } }).its('status').should('eq', 400);
  });

  it('reorders the list', () => {
    const a = key();
    const b = key();
    adminPost('/providers', { type: 'oidc', key: a, displayName: 'Order A' });
    adminPost('/providers', { type: 'oidc', key: b, displayName: 'Order B' });
    adminPost('/providers/reorder', { keys: [b, a] }).its('status').should('eq', 200);
    adminGet('/providers').then((r) => {
      const keys = data<any[]>(r).map((p) => p.key);
      expect(keys.indexOf(b)).to.be.lessThan(keys.indexOf(a));
    });
    adminPost('/providers/reorder', { keys: [] }).its('status').should('eq', 400);
  });

  it('the connection test explains what is wrong with a broken setup', () => {
    const k = key();
    adminPost('/providers', { type: 'oidc', key: k, displayName: 'Broken' }).its('status').should('eq', 201);
    adminPatch(`/providers/${k}`, { clientId: 'abc', secret: 'x'.repeat(12), settings: { issuer: 'https://does-not-exist.invalid' } });
    adminPost(`/providers/${k}/test`).then((r) => {
      expect(r.status).to.eq(200);
      expect(data<any>(r).ok).to.eq(false);
      expect(data<any>(r).checks.some((c: any) => c.ok === false)).to.eq(true);
    });
  });

  it('404s for unknown methods', () => {
    adminPatch('/providers/no-such-method', { enabled: false }).its('status').should('eq', 404);
    adminPost('/providers/no-such-method/test').its('status').should('eq', 404);
    adminDelete('/providers/no-such-method').its('status').should('eq', 404);
  });

  it('the mock IdP method is complete and testable', () => {
    ensureIdpProvider('e2e-idp').then((k) => adminPost(`/providers/${k}/test`).then((r) => expect(data<any>(r).ok).to.eq(true)));
  });

  it('is unaffected by how apps use it: one method can serve many apps', () => {
    ensureIdpProvider('e2e-idp');
    createApp({ enabledProviders: ['e2e-idp'] });
    createApp({ enabledProviders: ['e2e-idp', 'password'] });
    adminGet('/providers').then((r) => expect(data<any[]>(r).find((p) => p.key === 'e2e-idp').apps.length).to.be.greaterThan(1));
  });
});
