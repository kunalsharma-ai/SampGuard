/** Unique, readable ids so a spec never collides with data from an earlier run. */
export const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
let counter = 0;

export const uniq = (prefix: string): string => `${prefix}-${RUN}-${++counter}`;
export const uniqEmail = (prefix = 'user'): string => `${uniq(prefix)}@e2e.test`;

/** Meets the password policy (10+ chars, not common, no email name). */
export const PASSWORD = 'Correct-Horse-Battery-9';
export const NEW_PASSWORD = 'Another-Strong-Passphrase-7';

export const env = (key: string): string => {
  const v = Cypress.env(key) as string | undefined;
  if (!v) throw new Error(`Missing Cypress env ${key}. Set E2E_${key} (see e2e/README.md).`);
  return v;
};
