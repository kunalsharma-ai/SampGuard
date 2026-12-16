describe('Sign-in page: edge states', () => {
  it('without a uid explains that the link expired', () => {
    cy.visit('/signin');
    cy.contains('Sign-in link expired').should('be.visible');
  });

  it('shows the message from the URL as plain text (no HTML / script injection)', () => {
    const payload = '<img src=x onerror="window.__xss=1">';
    cy.visit(`/signin?error=PROVIDER_ERROR&message=${encodeURIComponent(payload)}`, { onBeforeLoad: (w) => ((w as any).__xss = 0) });
    cy.contains('Sign-in link expired').should('be.visible');
    cy.window().its('__xss').should('eq', 0);
    cy.get('img[src="x"]').should('not.exist');
  });

  it('does not run script from the app name or uid parameters', () => {
    cy.visit(`/signin?uid=${encodeURIComponent('"><script>window.__xss=1</script>')}&app=${encodeURIComponent('<b onmouseover=1>x</b>')}`, { onBeforeLoad: (w) => ((w as any).__xss = 0) });
    cy.window().its('__xss').should('eq', 0);
    cy.get('script:contains("__xss")').should('not.exist');
  });

  it('an unknown uid shows a recoverable error, not a spinner forever', () => {
    cy.visit('/signin?uid=does-not-exist');
    cy.contains('Sign-in link expired', { timeout: 15000 }).should('be.visible');
    cy.get('[role="alert"]').should('not.be.empty');
  });

  it('unknown pages show the 404 page', () => {
    cy.visit('/this/page/does/not/exist', { failOnStatusCode: false });
    cy.contains('Page not found').should('be.visible');
  });

  it('/callback with garbage parameters does not hang or crash', () => {
    cy.visit('/callback?code=garbage&state=nope');
    cy.contains('Sign-in failed', { timeout: 20000 }).should('be.visible');
    cy.contains('a', 'Try again').should('be.visible');
  });

  it('/activate without a token says the link is missing', () => {
    cy.visit('/activate');
    cy.contains('Activation link missing').should('be.visible');
  });

  it('/no-access renders the access-denied screen with both actions', () => {
    cy.visit('/no-access?app=E2E%20Billing&message=Nope');
    cy.contains('No access to this app').should('be.visible');
    cy.contains('a', 'Use another account').should('have.attr', 'href').and('contain', '/signin');
    cy.contains('Nope').should('be.visible');
  });

  it('/no-access shows a hostile message as text, not markup', () => {
    cy.visit(`/no-access?message=${encodeURIComponent('<i id="pwn">x</i>')}`);
    cy.get('#pwn').should('not.exist');
    cy.contains('<i id="pwn">').should('be.visible');
  });

  it('serves the SPA for deep links (refresh works)', () => {
    cy.visit('/register');
    cy.reload();
    cy.contains(/Create your account|Sign-up is closed/).should('be.visible');
  });

  it('sets security headers', () => {
    cy.request('/').then((res) => {
      expect(res.headers['x-content-type-options']).to.eq('nosniff');
    });
    cy.request('/api/v1/health').then((res) => {
      expect(res.headers).not.to.have.property('x-powered-by');
      expect(res.headers['x-content-type-options']).to.eq('nosniff');
    });
  });
});
