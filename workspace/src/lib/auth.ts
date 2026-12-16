import { UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';
import { publicConfig } from './api';

/**
 * The Super Workspace is itself an OIDC client of SampGuard (public client,
 * Authorization Code + PKCE). Tokens live in sessionStorage for this tab only.
 */
let manager: Promise<UserManager> | undefined;

export function userManager(): Promise<UserManager> {
  manager ??= publicConfig().then(
    (c) =>
      new UserManager({
        authority: c.issuer,
        client_id: c.workspaceClientId,
        redirect_uri: `${window.location.origin}/callback`,
        post_logout_redirect_uri: `${window.location.origin}/signed-out`,
        response_type: 'code',
        scope: c.scope,
        userStore: new WebStorageStateStore({ store: window.sessionStorage }),
        automaticSilentRenew: true,
        loadUserInfo: false,
      }),
  );
  manager.catch(() => {
    manager = undefined;
  });
  return manager;
}

export async function currentUser(): Promise<User | null> {
  const um = await userManager();
  const user = await um.getUser();
  return user && !user.expired ? user : null;
}

export async function signIn(returnTo = '/'): Promise<void> {
  await (await userManager()).signinRedirect({ state: { returnTo } });
}

export async function signOut(): Promise<void> {
  const um = await userManager();
  const user = await um.getUser();
  await um.removeUser();
  await um.signoutRedirect({ id_token_hint: user?.id_token });
}
