import type { ProviderType } from '../../models/login-provider.js';

/**
 * Built-in knowledge about each provider type: endpoints, scopes and how to
 * read the user's profile. Admins only enter Client ID / secret (and a few
 * settings); everything else comes from here.
 */
export interface ProviderSettings {
  tenant?: string | null;
  teamId?: string | null;
  keyId?: string | null;
  dataCenter?: string | null;
  issuer?: string | null;
  scopes?: string | null;
  trustEmail?: boolean | null;
}

export interface Endpoints {
  authorize: string;
  token: string;
  jwks?: string;
  /** Accepted `iss` values of the ID token (exact strings or a pattern). */
  issuer?: string | RegExp;
  userinfo?: string;
}

export interface TypeInfo {
  label: string;
  /** Uses OpenID Connect (we get and verify an ID token). */
  oidc: boolean;
  pkce: boolean;
  tokenAuth: 'basic' | 'post';
  responseMode?: 'form_post';
  scopes: string;
  /** What the admin must fill in, shown in the console. */
  needs: ('clientId' | 'secret' | 'tenant' | 'teamId' | 'keyId' | 'dataCenter' | 'issuer')[];
  docs: string;
  endpoints?: (s: ProviderSettings) => Endpoints;
}

export const ZOHO_DCS = ['com', 'in', 'eu', 'com.au', 'jp', 'ca', 'sa', 'uk'] as const;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CATALOG: Record<ProviderType, TypeInfo> = {
  password: { label: 'Email & password', oidc: false, pkce: false, tokenAuth: 'post', scopes: '', needs: [], docs: '' },
  google: {
    label: 'Google',
    oidc: true,
    pkce: true,
    tokenAuth: 'post',
    scopes: 'openid email profile',
    needs: ['clientId', 'secret'],
    docs: 'https://console.cloud.google.com/apis/credentials',
    endpoints: () => ({
      authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
      token: 'https://oauth2.googleapis.com/token',
      jwks: 'https://www.googleapis.com/oauth2/v3/certs',
      issuer: /^(https:\/\/)?accounts\.google\.com$/,
    }),
  },
  microsoft: {
    label: 'Microsoft',
    oidc: true,
    pkce: true,
    tokenAuth: 'post',
    scopes: 'openid email profile',
    needs: ['clientId', 'secret', 'tenant'],
    docs: 'https://entra.microsoft.com → App registrations',
    endpoints: (s) => {
      const tenant = s.tenant || 'common';
      return {
        authorize: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize`,
        token: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
        jwks: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/discovery/v2.0/keys`,
        // Single tenant: exact issuer. common/organizations/consumers: any tenant's v2 issuer (checked against `tid`).
        issuer: GUID.test(tenant) ? `https://login.microsoftonline.com/${tenant}/v2.0` : /^https:\/\/login\.microsoftonline\.com\/[0-9a-f-]{36}\/v2\.0$/,
      };
    },
  },
  linkedin: {
    label: 'LinkedIn',
    oidc: true,
    pkce: false,
    tokenAuth: 'post',
    scopes: 'openid profile email',
    needs: ['clientId', 'secret'],
    docs: 'https://www.linkedin.com/developers/apps → Auth (product: Sign In with LinkedIn using OpenID Connect)',
    endpoints: () => ({
      authorize: 'https://www.linkedin.com/oauth/v2/authorization',
      token: 'https://www.linkedin.com/oauth/v2/accessToken',
      jwks: 'https://www.linkedin.com/oauth/openid/jwks',
      issuer: 'https://www.linkedin.com/oauth',
    }),
  },
  apple: {
    label: 'Apple',
    oidc: true,
    pkce: false,
    tokenAuth: 'post',
    responseMode: 'form_post',
    scopes: 'name email',
    needs: ['clientId', 'secret', 'teamId', 'keyId'],
    docs: 'https://developer.apple.com/account/resources → Services ID + Sign in with Apple key (.p8)',
    endpoints: () => ({
      authorize: 'https://appleid.apple.com/auth/authorize',
      token: 'https://appleid.apple.com/auth/token',
      jwks: 'https://appleid.apple.com/auth/keys',
      issuer: 'https://appleid.apple.com',
    }),
  },
  facebook: {
    label: 'Facebook',
    oidc: false,
    pkce: false,
    tokenAuth: 'post',
    scopes: 'email public_profile',
    needs: ['clientId', 'secret'],
    docs: 'https://developers.facebook.com/apps → Facebook Login',
    endpoints: () => ({
      authorize: 'https://www.facebook.com/v21.0/dialog/oauth',
      token: 'https://graph.facebook.com/v21.0/oauth/access_token',
      userinfo: 'https://graph.facebook.com/v21.0/me?fields=id,name,email,picture.type(large)',
    }),
  },
  github: {
    label: 'GitHub',
    oidc: false,
    pkce: true,
    tokenAuth: 'post',
    scopes: 'read:user user:email',
    needs: ['clientId', 'secret'],
    docs: 'https://github.com/settings/developers → OAuth Apps',
    endpoints: () => ({
      authorize: 'https://github.com/login/oauth/authorize',
      token: 'https://github.com/login/oauth/access_token',
      userinfo: 'https://api.github.com/user',
    }),
  },
  x: {
    label: 'X (Twitter)',
    oidc: false,
    pkce: true,
    tokenAuth: 'basic',
    scopes: 'users.read tweet.read users.email',
    needs: ['clientId', 'secret'],
    docs: 'https://developer.x.com/en/portal/dashboard → User authentication settings (OAuth 2.0, Web App)',
    endpoints: () => ({
      authorize: 'https://x.com/i/oauth2/authorize',
      token: 'https://api.x.com/2/oauth2/token',
      userinfo: 'https://api.x.com/2/users/me?user.fields=profile_image_url,confirmed_email',
    }),
  },
  zoho: {
    label: 'Zoho',
    oidc: false,
    pkce: false,
    tokenAuth: 'post',
    scopes: 'AaaServer.profile.Read',
    needs: ['clientId', 'secret', 'dataCenter'],
    docs: 'https://api-console.zoho.com → Server-based Applications',
    endpoints: (s) => {
      const dc = ZOHO_DCS.includes((s.dataCenter ?? 'com') as (typeof ZOHO_DCS)[number]) ? s.dataCenter || 'com' : 'com';
      return {
        authorize: `https://accounts.zoho.${dc}/oauth/v2/auth`,
        token: `https://accounts.zoho.${dc}/oauth/v2/token`,
        userinfo: `https://accounts.zoho.${dc}/oauth/user/info`,
      };
    },
  },
  oidc: {
    label: 'Company SSO (OpenID Connect)',
    oidc: true,
    pkce: true,
    tokenAuth: 'basic',
    scopes: 'openid email profile',
    needs: ['clientId', 'secret', 'issuer'],
    docs: 'Your identity provider (Okta, Entra ID, Google Workspace, Keycloak, Zoho …)',
    // Endpoints come from the issuer's discovery document (see client.ts).
  },
};

export const isGuidTenant = (t?: string | null) => Boolean(t && GUID.test(t));
