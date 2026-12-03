import passport from 'passport';
import type { AuthConnector } from './types.js';
import { passwordConnector } from './password.js';

/**
 * Registered login methods. Add new connectors here (Google, Microsoft, SAML,
 * LDAP, email OTP …) — see Developer Guide §7. Enable/disable per workspace or
 * app is planned (FR-LM-10); today every registered connector is enabled.
 */
const connectors: AuthConnector[] = [passwordConnector];

export function registerConnectors(): void {
  for (const c of connectors) passport.use(c.id, c.strategy());
}

export function enabledConnectors(): Pick<AuthConnector, 'id' | 'label' | 'type'>[] {
  return connectors.map(({ id, label, type }) => ({ id, label, type }));
}
