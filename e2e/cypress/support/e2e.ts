import './commands';

// Rate limits are per IP and Cypress runs everything from one IP, so each test starts from zero.
// (Specs that test the limits themselves run their own sequences inside one test.)
beforeEach(() => {
  cy.task('resetRateLimits', null, { log: false });
});

// A failing app should fail the test, but a few noisy browser warnings are not app failures.
Cypress.on('uncaught:exception', (err) => {
  if (/ResizeObserver loop/.test(err.message)) return false;
  return true;
});
