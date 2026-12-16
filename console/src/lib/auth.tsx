import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';
import { api, apiPaged, ApiError, publicConfig } from './api';
import { startErrorMessage } from './start-error';
import { Alert, AuthLayout, Button } from '../components/ui';

/** The console is a public OIDC client of SampGuard (Code + PKCE), audience = sampguard-console. */
const BASE = `${window.location.origin}/admin`;
let manager: Promise<UserManager> | undefined;

export function userManager(): Promise<UserManager> {
  manager ??= publicConfig().then(
    (c) =>
      new UserManager({
        authority: c.issuer,
        client_id: c.consoleClientId,
        redirect_uri: `${BASE}/callback`,
        post_logout_redirect_uri: `${BASE}/`,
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

interface AuthState {
  user: User;
  call: <T>(path: string, init?: RequestInit) => Promise<T>;
  callPaged: <T>(path: string) => ReturnType<typeof apiPaged<T>>;
  isSuperAdmin: boolean;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

export function AuthProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [startError, setStartError] = useState<ReturnType<typeof startErrorMessage> | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const um = await userManager();
        um.events.addUserLoaded((u) => {
          if (!cancelled) setUser(u);
        });
        const u = await um.getUser();
        if (u && !u.expired) setUser(u);
        else await um.signinRedirect({ state: { returnTo: window.location.pathname.replace(/^\/admin/, '') || '/' } });
      } catch (e) {
        if (!cancelled) setStartError(startErrorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const signOut = useCallback(async () => {
    const um = await userManager();
    const u = await um.getUser();
    await um.removeUser();
    await um.signoutRedirect({ id_token_hint: u?.id_token });
  }, []);

  const call = useCallback(
    async <T,>(path: string, init: RequestInit = {}) => {
      try {
        return await api<T>(path, { ...init, token: user?.access_token });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          const um = await userManager();
          await um.removeUser();
          await um.signinRedirect({ state: { returnTo: window.location.pathname.replace(/^\/admin/, '') || '/' } });
        }
        throw e;
      }
    },
    [user],
  );

  const callPaged = useCallback(<T,>(path: string) => apiPaged<T>(path, user?.access_token), [user]);
  const isSuperAdmin = ((user?.profile as { app_roles?: string[] } | undefined)?.app_roles ?? []).includes('super_admin');

  if (!user && startError)
    return (
      <AuthLayout title={startError.title}>
        <Alert>{startError.message}</Alert>
        {startError.detail && <p className="mt-3 break-words text-xs text-slate-400">{startError.detail}</p>}
        <Button
          className="mt-6"
          onClick={() => {
            setStartError(null);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </AuthLayout>
    );
  if (!user) return <>{fallback}</>;
  return <Ctx.Provider value={{ user, call, callPaged, isSuperAdmin, signOut }}>{children}</Ctx.Provider>;
}
