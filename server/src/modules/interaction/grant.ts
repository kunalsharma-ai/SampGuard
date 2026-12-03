import type Provider from 'oidc-provider';
import { RESOURCE_SCOPE, resourceFor } from '../../oidc/built-in-clients.js';

const OIDC_SCOPES = new Set(['openid', 'email', 'profile', 'entitlements', 'offline_access']);

export type Details = Awaited<ReturnType<Provider['interactionDetails']>>;

/** Builds (or extends) the grant covering what the client asked for. */
export async function buildGrant(provider: Provider, details: Details, accountId: string): Promise<string> {
  const clientId = String(details.params.client_id);
  const grant = details.grantId
    ? ((await provider.Grant.find(details.grantId)) ?? new provider.Grant({ accountId, clientId }))
    : new provider.Grant({ accountId, clientId });

  const requested = String(details.params.scope ?? 'openid').split(/\s+/).filter(Boolean);
  const oidcScopes = requested.filter((s) => OIDC_SCOPES.has(s));
  if (oidcScopes.length) grant.addOIDCScope(oidcScopes.join(' '));

  const missing = details.prompt.details as {
    missingOIDCScope?: string[];
    missingOIDCClaims?: string[];
    missingResourceScopes?: Record<string, string[]>;
  };
  if (missing.missingOIDCScope?.length) grant.addOIDCScope(missing.missingOIDCScope.join(' '));
  if (missing.missingOIDCClaims?.length) grant.addOIDCClaims(missing.missingOIDCClaims);
  for (const [indicator, scopes] of Object.entries(missing.missingResourceScopes ?? {})) {
    grant.addResourceScope(indicator, scopes.join(' '));
  }
  if (requested.includes(RESOURCE_SCOPE)) grant.addResourceScope(resourceFor(clientId), RESOURCE_SCOPE);

  return grant.save();
}

