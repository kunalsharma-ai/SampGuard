import { begin, redirectUriFor } from '../support/oidc';

describe('Health, public config and discovery', () => {
  it('GET /health reports ok with every dependency', () => {
    cy.request('/api/v1/health').then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.data.status).to.eq('ok');
      expect(res.body.data.checks.mongo).to.eq(true);
      expect(res.body.data.checks.redis).to.eq(true);
    });
  });

  it('GET /public-config exposes only non-secret runtime settings', () => {
    cy.request('/api/v1/public-config').then((res) => {
      const d = res.body.data;
      expect(res.status).to.eq(200);
      expect(d.issuer).to.eq(`${Cypress.config('baseUrl')}/oidc`);
      expect(d.publicUrl).to.eq(Cypress.config('baseUrl'));
      expect(d.consoleClientId).to.eq('sampguard-console');
      expect(d.workspaceClientId).to.eq('sampguard-workspace');
      expect(d.scope).to.contain('openid');
      expect(d.signupEnabled).to.be.a('boolean');
      expect(JSON.stringify(res.body)).not.to.match(/secret|password|key/i);
    });
  });

  it('API answers are never cached', () => {
    cy.request('/api/v1/public-config').its('headers.cache-control').should('match', /no-store/);
  });

  it('serves the OIDC discovery document with the right issuer and PKCE', () => {
    cy.request('/oidc/.well-known/openid-configuration').then((res) => {
      const d = res.body;
      expect(res.status).to.eq(200);
      expect(d.issuer).to.eq(`${Cypress.config('baseUrl')}/oidc`);
      expect(d.code_challenge_methods_supported).to.deep.eq(['S256']);
      expect(d.response_types_supported).to.deep.eq(['code']);
      expect(d.grant_types_supported).to.include('authorization_code');
      // No implicit and no password (ROPC) grant.
      expect(d.grant_types_supported).not.to.include('implicit');
      expect(d.grant_types_supported).not.to.include('password');
      expect(d.id_token_signing_alg_values_supported).not.to.include('none');
    });
  });

  it('publishes a JWKS with public keys only', () => {
    cy.request('/oidc/jwks').then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.keys).to.have.length.greaterThan(0);
      for (const k of res.body.keys) {
        expect(k.d, 'private exponent must never be published').to.eq(undefined);
        expect(k.p).to.eq(undefined);
        expect(k.kid).to.be.a('string');
      }
    });
  });

  it('unknown API routes give a JSON 404', () => {
    cy.request({ url: '/api/v1/does-not-exist', failOnStatusCode: false }).then((res) => {
      expect(res.status).to.eq(404);
      expect(res.body.error.code).to.eq('NOT_FOUND');
    });
  });

  it('malformed JSON gives a 400 INVALID_JSON, not a stack trace', () => {
    cy.request({ method: 'POST', url: '/api/v1/signup', body: '{"name":', headers: { 'content-type': 'application/json' }, failOnStatusCode: false }).then((res) => {
      expect(res.status).to.eq(400);
      expect(res.body.error.code).to.eq('INVALID_JSON');
      expect(JSON.stringify(res.body)).not.to.match(/at .*\.(js|ts):\d+/);
    });
  });

  it('/admin redirects through the shared sign-in page', () => {
    cy.visit('/admin/');
    cy.location('pathname', { timeout: 20000 }).should('eq', '/signin');
    cy.location('search').should('match', /uid=/);
    cy.contains('h1, h2', 'Sign in').should('be.visible');
  });

  it('/oidc/auth without PKCE is refused', () => {
    const q = new URLSearchParams({ client_id: 'sampguard-workspace', redirect_uri: `${Cypress.config('baseUrl')}/callback`, response_type: 'code', scope: 'openid' });
    cy.request({ url: `/oidc/auth?${q}`, followRedirect: false, failOnStatusCode: false }).then((res) => {
      // oidc-provider answers a PKCE-less request by redirecting back with an error (or by rendering an error page).
      const loc = String(res.headers.location ?? '');
      expect(res.status === 303 || res.status === 302 || res.status === 400).to.eq(true);
      if (loc) expect(loc).to.match(/error=invalid_request|\/api\/v1\/interaction\//);
      if (loc.includes('/interaction/')) {
        throw new Error('authorize without code_challenge must not start an interaction');
      }
    });
  });

  it('begin() helper reaches an interaction for the built-in workspace client', () => {
    begin({ clientId: 'sampguard-workspace', redirectUri: `${Cypress.config('baseUrl')}/callback` }).then((b) => {
      expect(b.uid).to.not.eq('');
    });
    expect(redirectUriFor('x')).to.contain('/e2e-rp/x');
  });
});
