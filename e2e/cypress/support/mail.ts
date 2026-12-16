import { env } from './ids';

export interface MailMessage {
  id: string;
  subject: string;
  text: string;
  html: string;
}

const base = () => env('MAILPIT_URL').replace(/\/+$/, '');

/** Mail catcher (Mailpit) helpers. SampGuard is configured to send all mail there. */
export const mailbox = {
  clear(): Cypress.Chainable {
    return cy.request({ method: 'DELETE', url: `${base()}/api/v1/messages`, failOnStatusCode: false });
  },

  /** Number of messages delivered to an address. */
  count(to: string): Cypress.Chainable<number> {
    return cy
      .request(`${base()}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}&limit=50`)
      .then((res) => ((res.body as { messages?: unknown[] }).messages ?? []).length);
  },

  /** Waits for a message to `to` (optionally with a subject fragment); fails after ~15 s. */
  waitFor(to: string, subject?: string, tries = 30): Cypress.Chainable<MailMessage> {
    return cy.request(`${base()}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}&limit=50`).then((res) => {
      const list = ((res.body as { messages?: { ID: string; Subject: string }[] }).messages ?? []).filter(
        (m) => !subject || m.Subject.toLowerCase().includes(subject.toLowerCase()),
      );
      const hit = list[0]; // newest first
      if (hit) {
        return cy.request(`${base()}/api/v1/message/${hit.ID}`).then((r) => {
          const b = r.body as { Subject: string; Text: string; HTML: string };
          return { id: hit.ID, subject: b.Subject, text: b.Text, html: b.HTML };
        });
      }
      if (tries <= 0) throw new Error(`No mail to ${to}${subject ? ` with subject "${subject}"` : ''} arrived in time.`);
      return cy.wait(500, { log: false }).then(() => mailbox.waitFor(to, subject, tries - 1));
    });
  },

  /** Pulls the single-use activation token out of a mail. */
  activationToken(mail: MailMessage): string {
    const m = /\/activate\?token=([A-Za-z0-9_-]+)/.exec(mail.text);
    if (!m?.[1]) throw new Error(`No activation link in mail "${mail.subject}":\n${mail.text}`);
    return m[1];
  },
};
