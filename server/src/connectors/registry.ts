import passport from 'passport';
import type { AuthConnector } from './types.js';
import { passwordConnector } from './password.js';

/**
 * Passport strategies for credential-based methods (email + password).
 * Redirect-based providers (Google, Microsoft, LinkedIn, Apple, Facebook,
 * GitHub, X, Zoho, company OIDC) are configured in the database
 * (login_providers) and handled by modules/federation — see Developer Guide §7.
 */
const connectors: AuthConnector[] = [passwordConnector];

export function registerConnectors(): void {
  for (const c of connectors) passport.use(c.id, c.strategy());
}
