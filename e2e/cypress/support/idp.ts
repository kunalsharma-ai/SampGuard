import { env } from './ids';

export interface IdpProfile {
  sub?: string;
  email?: string | null;
  email_verified?: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
}

export type IdpMode =
  | 'approve'
  | 'deny' // user clicks "cancel" at the provider
  | 'server_error' // provider redirects back with error=server_error
  | 'bad_nonce' // ID token with a different nonce
  | 'bad_aud' // ID token for another client
  | 'bad_iss' // ID token from another issuer
  | 'expired' // ID token already expired
  | 'bad_sig' // ID token signed with a key that is not in the JWKS
  | 'no_id_token' // token response without an ID token
  | 'token_error'; // token endpoint answers 500

const control = () => env('IDP_CONTROL_URL').replace(/\/+$/, '');

/** Remote control for the mock OpenID Connect provider (mock-idp/server.mjs). */
export const idp = {
  issuer: () => env('IDP_ISSUER').replace(/\/+$/, ''),
  clientId: () => env('IDP_CLIENT_ID'),
  clientSecret: () => env('IDP_CLIENT_SECRET'),

  reset: () => cy.request('POST', `${control()}/__control/reset`),
  profile: (p: IdpProfile) => cy.request('POST', `${control()}/__control/profile`, p),
  mode: (mode: IdpMode) => cy.request('POST', `${control()}/__control/mode`, { mode }),
  last: () => cy.request(`${control()}/__control/last`).then((r) => r.body as { authorize: Record<string, string> | null; token: Record<string, unknown> | null; mode: string }),

  /** The provider's authorize endpoint over plain HTTP (same handler as HTTPS), for tests that drive the redirects by hand. */
  httpAuthorize: (httpsUrl: string) => httpsUrl.replace(idp.issuer(), control()),
};
