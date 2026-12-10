import Provider, { errors, type Configuration, type FindAccount, type KoaContextWithOIDC, type Adapter } from 'oidc-provider';
import type { JWK } from 'jose';
import { safeEqual, sha256 } from '../lib/crypto.js';
import { RESOURCE_SCOPE, clientIdFromResource, resourceFor } from './built-in-clients.js';
import { HINT_PARAMS } from '../modules/federation/broker.js';
import { renderErrorPage, renderLogoutPage, renderPostLogoutPage } from './pages.js';

export interface ProviderOptions {
  issuer: string;
  jwks: JWK[];
  cookieKeys: string[];
  adapter: new (name: string) => Adapter;
  findAccount: FindAccount;
  /** Extra claims for JWT access tokens (email, app roles). */
  accessTokenClaims?: (accountId: string, clientId: string) => Promise<Record<string, unknown> | undefined>;
  production: boolean;
  /** Number of trusted reverse proxies in front of the server (same as Express TRUST_PROXY). */
  trustProxyHops?: number;
}

/**
 * oidc-provider configuration (OpenID Certified core). We do NOT hand-write
 * /authorize, /token, /jwks, logout, introspection or revocation.
 *
 * Endpoints (mounted under /oidc): discovery, /auth, /token, /me (userinfo),
 * /jwks, /session/end, /token/introspection, /token/revocation.
 */
export function createProvider(opts: ProviderOptions): Provider {
  const configuration: Configuration = {
    adapter: opts.adapter,
    findAccount: opts.findAccount,
    jwks: { keys: opts.jwks as never },
    cookies: {
      keys: opts.cookieKeys,
      long: { httpOnly: true, sameSite: 'lax', signed: true, secure: opts.production },
      short: { httpOnly: true, sameSite: 'lax', signed: true, secure: opts.production },
    },
    claims: {
      // identity_provider: which login method was used (e.g. "google"); absent for email & password.
      openid: ['sub', 'identity_provider'],
      email: ['email', 'email_verified'],
      profile: ['name', 'given_name', 'family_name', 'picture', 'updated_at'],
      entitlements: ['app_roles'],
    },
    // 'access' is a RESOURCE scope (see resourceIndicators), not an OIDC scope.
    scopes: ['openid', 'offline_access', 'email', 'profile', 'entitlements'],
    clientAuthMethods: ['client_secret_basic', 'client_secret_post', 'private_key_jwt', 'none'],
    enabledJWA: {
      idTokenSigningAlgValues: ['RS256'],
      requestObjectSigningAlgValues: ['RS256', 'PS256', 'ES256'],
      clientAuthSigningAlgValues: ['RS256', 'PS256', 'ES256'],
    },
    pkce: { required: () => true },
    // Provider hint: kc_idp_hint (Keycloak's name, used by SampConnect) or idp_hint.
    extraParams: [...HINT_PARAMS],
    responseTypes: ['code'],
    features: {
      devInteractions: { enabled: false },
      introspection: { enabled: true },
      revocation: { enabled: true },
      clientCredentials: { enabled: true },
      backchannelLogout: { enabled: true },
      rpInitiatedLogout: {
        enabled: true,
        logoutSource: renderLogoutPage,
        postLogoutSuccessSource: renderPostLogoutPage,
      },
      resourceIndicators: {
        enabled: true,
        // Every authorization targets the requesting app's own resource, so the
        // access token is a JWT whose audience is that app.
        defaultResource: (_ctx, client) => resourceFor(client.clientId),
        useGrantedResource: () => true,
        getResourceServerInfo: (_ctx, resourceIndicator, client) => {
          const audienceClient = clientIdFromResource(resourceIndicator);
          if (!audienceClient || audienceClient !== client.clientId) {
            throw new errors.InvalidTarget('resource must be the requesting application');
          }
          return {
            scope: RESOURCE_SCOPE,
            audience: resourceIndicator,
            accessTokenTTL: 10 * 60,
            accessTokenFormat: 'jwt',
            jwt: { sign: { alg: 'RS256' } },
          };
        },
      },
    },
    extraTokenClaims: async (_ctx, token) => {
      if (!opts.accessTokenClaims || !('accountId' in token) || !token.accountId) return undefined;
      return opts.accessTokenClaims(String(token.accountId), String(token.clientId));
    },
    // Refresh tokens for every client allowed to use the refresh_token grant (rotation is on by default).
    issueRefreshToken: async (_ctx, client) => client.grantTypeAllowed('refresh_token'),
    ttl: {
      AccessToken: 10 * 60,
      AuthorizationCode: 60,
      ClientCredentials: 10 * 60,
      IdToken: 60 * 60,
      Interaction: 60 * 60,
      Session: 14 * 24 * 60 * 60,
      Grant: 30 * 24 * 60 * 60,
      RefreshToken: 30 * 24 * 60 * 60,
    },
    interactions: {
      url: (_ctx, interaction) => `/api/v1/interaction/${interaction.uid}`,
    },
    renderError: renderErrorPage,
    // Access tokens target each app's resource (not userinfo), so put the
    // requested claims (email, name, app_roles…) in the ID token itself.
    conformIdTokenClaims: false,
    rotateRefreshToken: true,
  };

  const provider = new Provider(opts.issuer, configuration);
  // Read the client IP exactly like Express does with `trust proxy = N`:
  // only the last N X-Forwarded-For entries are trusted, so a client cannot
  // spoof its IP by sending its own X-Forwarded-For header (matters for IP blocks).
  const hops = opts.trustProxyHops ?? 0;
  provider.proxy = hops > 0;
  (provider as unknown as { maxIpsCount: number }).maxIpsCount = hops;

  // Client secrets are stored as SHA-256 hashes (AGENTS.md §4.7). Secrets are
  // 256-bit random values, so a fast hash is appropriate (no dictionary risk).
  provider.Client.prototype.compareClientSecret = async function compareClientSecret(this: { clientSecret?: string }, actual: string) {
    if (!this.clientSecret || typeof actual !== 'string') return false;
    return safeEqual(this.clientSecret, sha256(actual));
  };

  return provider;
}

export type { KoaContextWithOIDC };
