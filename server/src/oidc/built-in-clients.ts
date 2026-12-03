import type { ClientMetadata } from 'oidc-provider';

/** First-party clients that are part of SampGuard itself (public SPA clients, PKCE). */
export const CONSOLE_CLIENT_ID = 'sampguard-console';
export const WORKSPACE_CLIENT_ID = 'sampguard-workspace';

export const RESOURCE_SCOPE = 'access';

/** Each application is its own resource server: access tokens are JWTs with aud = this URN. */
export const resourceFor = (clientId: string) => `urn:sampguard:app:${clientId}`;
export const clientIdFromResource = (resource: string) =>
  resource.startsWith('urn:sampguard:app:') ? resource.slice('urn:sampguard:app:'.length) : undefined;

export function builtInClients(publicUrl: string): ClientMetadata[] {
  return [
    {
      client_id: CONSOLE_CLIENT_ID,
      client_name: 'SampGuard Admin Console',
      application_type: 'web',
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      redirect_uris: [`${publicUrl}/admin/callback`],
      post_logout_redirect_uris: [`${publicUrl}/admin/`],
    },
    {
      client_id: WORKSPACE_CLIENT_ID,
      client_name: 'SampGuard Super Workspace',
      application_type: 'web',
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      redirect_uris: [`${publicUrl}/callback`],
      post_logout_redirect_uris: [`${publicUrl}/signed-out`],
    },
  ];
}
