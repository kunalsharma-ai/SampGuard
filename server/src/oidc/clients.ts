import type { ClientMetadata } from 'oidc-provider';
import { Application, type ApplicationFields } from '../models/application.js';
import { builtInClients } from './built-in-clients.js';

/**
 * Converts an application record into OIDC client metadata.
 * `client_secret` holds the SHA-256 HASH of the real secret; the provider's
 * compareClientSecret is overridden to hash the presented secret first
 * (see provider.ts). HMAC-based algorithms are disabled, so the hash is never
 * used as a key.
 */
export function toClientMetadata(app: ApplicationFields & { secretHash?: string | null }): ClientMetadata | undefined {
  if (app.status === 'retired') return undefined;
  const isPublic = app.type === 'spa' || app.type === 'native';
  const grantTypes = ['authorization_code', 'refresh_token'];
  if (app.allowClientCredentials && !isPublic) grantTypes.push('client_credentials');

  const meta: ClientMetadata = {
    client_id: app.clientId,
    client_name: app.name,
    application_type: app.type === 'native' ? 'native' : 'web',
    grant_types: app.type === 'machine' ? ['client_credentials'] : grantTypes,
    response_types: app.type === 'machine' ? [] : ['code'],
    redirect_uris: app.type === 'machine' ? [] : app.redirectUris,
    post_logout_redirect_uris: app.postLogoutRedirectUris ?? [],
    token_endpoint_auth_method: isPublic ? 'none' : 'client_secret_basic',
  };
  if (!isPublic) {
    if (!app.secretHash) return undefined; // confidential client without secret cannot authenticate
    meta.client_secret = app.secretHash;
  }
  if (app.backchannelLogoutUri) {
    meta.backchannel_logout_uri = app.backchannelLogoutUri;
    meta.backchannel_logout_session_required = true;
  }
  if (app.logoUrl) meta.logo_uri = app.logoUrl;
  return meta;
}

export function makeClientResolver(publicUrl: string) {
  const builtIns = new Map(builtInClients(publicUrl).map((c) => [c.client_id, c]));
  return async (clientId: string): Promise<ClientMetadata | undefined> => {
    const builtIn = builtIns.get(clientId);
    if (builtIn) return builtIn;
    const app = await Application.findOne({ clientId, isDeleted: false }).select('+secretHash').lean<ApplicationFields & { secretHash?: string }>();
    return app ? toClientMetadata(app) : undefined;
  };
}
