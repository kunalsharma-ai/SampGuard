import type { Strategy } from 'passport';
import type { ZodType } from 'zod';

/** Normalised identity returned by every login method. */
export interface NormalisedProfile {
  userId?: string; // set when the connector already resolved a local user (e.g. password)
  email: string;
  emailVerified: boolean;
  name?: string;
  externalId?: string;
  groups?: string[];
}

/**
 * Every login method is a connector plugin (AGENTS.md §5). Core flows never
 * special-case a provider: they ask the registry for an enabled connector
 * and run its Passport strategy.
 */
export interface AuthConnector {
  id: string; // 'password' | 'google' | 'microsoft' | 'saml' | 'ldap' | ...
  label: string;
  type: 'credentials' | 'redirect';
  configSchema?: ZodType;
  strategy(config?: unknown): Strategy;
}
