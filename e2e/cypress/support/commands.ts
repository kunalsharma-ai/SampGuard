/// <reference types="cypress" />

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Cypress {
    interface Chainable {
      /** Finds a form control from its visible label text ("Email", "New password", ...). */
      field(label: string): Chainable<JQuery<HTMLElement>>;
      /** Types into a labelled field. */
      fill(label: string, value: string): Chainable<JQuery<HTMLElement>>;
      /** Picks an option of a labelled <select>. */
      choose(label: string, option: string): Chainable<JQuery<HTMLElement>>;
    }
  }
}

const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Fields are <label for=ID> + <input id=ID> (React useId ids contain ":" so we select with [id="..."]);
// Select / TextArea wrap the control inside the <label>.
Cypress.Commands.add('field', (label: string) =>
  cy.contains('label', new RegExp(`^\\s*${esc(label)}(\\b|\\s|$)`)).then(($l) => {
    const id = $l.attr('for');
    return id ? cy.get(`[id="${id}"]`) : cy.wrap($l).find('input, select, textarea');
  }),
);

Cypress.Commands.add('fill', (label: string, value: string) => cy.field(label).clear().type(value, { log: false }));

Cypress.Commands.add('choose', (label: string, option: string) => cy.field(label).select(option));

export {};
