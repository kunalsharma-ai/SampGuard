/**
 * Helpers that let an app use SampGuard as a sign-in broker (as SampConnect does):
 *  - a provider hint (kc_idp_hint / idp_hint) sends the person straight to one provider,
 *  - the ID token says which provider was used (identity_provider claim),
 *  - a public list of enabled providers (display data only, never secrets).
 */

/** Authorization request parameters accepted as a provider hint. Keycloak's name first. */
export const HINT_PARAMS = ['kc_idp_hint', 'idp_hint'] as const;

/** amr entry that records which provider signed the person in, e.g. "idp:google". */
const AMR_PREFIX = 'idp:';
export const amrForProvider = (key: string) => ['fed', `${AMR_PREFIX}${key}`];

/** The provider key recorded in an amr list, if the person signed in through a provider. */
export function identityProviderFromAmr(amr: unknown): string | undefined {
  if (!Array.isArray(amr)) return undefined;
  const hit = amr.find((v): v is string => typeof v === 'string' && v.startsWith(AMR_PREFIX));
  return hit ? hit.slice(AMR_PREFIX.length) : undefined;
}

/**
 * The provider key to go straight to, or undefined to show the normal sign-in page.
 * Only a provider that is switched on and offered for this app counts; email & password
 * is never a hint target. Unknown hints are ignored (Keycloak shows its login page too).
 */
export function pickHint(params: Record<string, unknown>, offered: { key: string; type: string }[]): string | undefined {
  for (const name of HINT_PARAMS) {
    const raw = params[name];
    if (typeof raw !== 'string' || !raw) continue;
    const key = raw.trim().toLowerCase();
    if (offered.some((p) => p.key === key && p.type !== 'password')) return key;
  }
  return undefined;
}

/** Brand marks SampConnect has built in; other types get no icon (generic button). */
const ICONS = new Set(['google', 'microsoft', 'linkedin', 'apple', 'facebook', 'github', 'x']);

export interface ListedProvider {
  id: string;
  name: string;
  enabled: true;
  display_order: number;
  icon?: string;
}

/** Provider list in the shape SampConnect reads: { providers: [...] }, in button order. */
export function providerList(offered: { key: string; type: string; displayName: string }[]): { providers: ListedProvider[] } {
  return {
    providers: offered
      .filter((p) => p.type !== 'password')
      .map((p, i) => ({ id: p.key, name: p.displayName, enabled: true as const, display_order: i + 1, ...(ICONS.has(p.type) ? { icon: p.type } : {}) })),
  };
}
