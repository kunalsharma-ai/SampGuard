/** Signs in through the real pages: opens `startPath`, lands on /signin, fills the form. */
export function uiSignIn(startPath: string, email: string, password: string): void {
  cy.visit(startPath);
  cy.location('pathname', { timeout: 30000 }).should('eq', '/signin');
  cy.fill('Email', email);
  cy.fill('Password', password);
  cy.contains('button', 'Sign in').click();
}

/** Console login as the bootstrap super admin. */
export function uiAdmin(path = '/admin/'): void {
  uiSignIn(path, Cypress.env('ADMIN_EMAIL') as string, Cypress.env('ADMIN_PASSWORD') as string);
  cy.contains('Overview', { timeout: 30000 }).should('be.visible');
}
