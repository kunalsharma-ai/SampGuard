import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'oidc-client-ts';
import { api, ApiError, post } from '../lib/api';
import { currentUser, signIn, signOut } from '../lib/auth';
import { startErrorMessage } from '../lib/start-error';
import { strength } from './activate';
import { Alert, AuthLayout, Button, Field, Logo, Spinner } from '../components/ui';

interface Me {
  id: string;
  email: string;
  name: string;
  consoleRole: string | null;
  workspaces: { id: string; name: string; role: string; plan: string }[];
}
interface LauncherApp {
  clientId: string;
  name: string;
  description: string;
  logoUrl: string | null;
  launchUrl: string | null;
  status: string;
  roles: string[];
}

const COLORS = ['from-indigo-500 to-violet-600', 'from-sky-500 to-indigo-600', 'from-emerald-500 to-teal-600', 'from-amber-500 to-orange-600', 'from-rose-500 to-pink-600', 'from-cyan-500 to-blue-600'];

/** FR-WSP-01..04: Super Workspace launcher. */
export function HomePage() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [me, setMe] = useState<Me | null>(null);
  const [apps, setApps] = useState<LauncherApp[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPw, setShowPw] = useState(false);
  const [startError, setStartError] = useState<ReturnType<typeof startErrorMessage> | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Not signed in → go to the SampGuard sign-in screen. Any failure is shown (it used to leave the spinner forever).
    currentUser()
      .then((u) => (u ? setUser(u) : signIn('/')))
      .catch((e: unknown) => setStartError(startErrorMessage(e)));
  }, [attempt]);

  const load = useCallback(async (u: User) => {
    try {
      const [m, a] = await Promise.all([api<Me>('/me', { token: u.access_token }), api<LauncherApp[]>('/me/apps', { token: u.access_token })]);
      setMe(m);
      setApps(a);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return void signIn('/');
      setError(e instanceof ApiError ? e.message : 'Could not load your workspace.');
    }
  }, []);

  useEffect(() => {
    if (user) void load(user);
  }, [user, load]);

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
  if (!user || (!me && !error)) return <Spinner label="Opening your workspace…" />;

  const firstName = me?.name.split(' ')[0] ?? '';
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Logo small />
          <div className="flex items-center gap-2">
            {me?.consoleRole && (
              <a href="/admin/" className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
                Admin console
              </a>
            )}
            <Button variant="ghost" onClick={() => setShowPw(true)}>
              Security
            </Button>
            <Button variant="secondary" onClick={() => void signOut()}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10">
        {error && <Alert>{error}</Alert>}
        {me && (
          <>
            <h1 className="text-3xl font-bold tracking-tight">Welcome back, {firstName} 👋</h1>
            <p className="mt-2 text-slate-600">
              {me.workspaces.length > 0 ? (
                <>
                  {me.workspaces.map((w) => w.name).join(', ')} · {me.email}
                </>
              ) : (
                me.email
              )}
            </p>

            <section className="mt-10" aria-labelledby="apps-h">
              <h2 id="apps-h" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                Your apps
              </h2>
              {apps && apps.length === 0 && (
                <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
                  <p className="font-semibold">No apps yet</p>
                  <p className="mt-1 text-sm text-slate-500">When your administrator gives you access to a Sampledge app, it will appear here.</p>
                </div>
              )}
              <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {apps?.map((a, i) => {
                  const disabled = !a.launchUrl || a.status === 'maintenance';
                  return (
                    <li key={a.clientId}>
                      <a
                        href={disabled ? undefined : a.launchUrl!}
                        aria-disabled={disabled}
                        className={`group flex h-full gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 transition ${disabled ? 'opacity-60' : 'hover:-translate-y-0.5 hover:shadow-md hover:ring-brand-500'}`}
                      >
                        {a.logoUrl ? (
                          <img src={a.logoUrl} alt="" className="h-12 w-12 rounded-xl object-contain" />
                        ) : (
                          <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-lg font-bold text-white ${COLORS[i % COLORS.length]}`}>
                            {a.name.replace(/^Samp/, '').slice(0, 1) || a.name.slice(0, 1)}
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className="block font-semibold group-hover:text-brand-700">{a.name}</span>
                          <span className="mt-0.5 block text-sm text-slate-500">{a.description}</span>
                          <span className="mt-2 flex flex-wrap gap-1">
                            {a.status === 'maintenance' && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Maintenance</span>}
                            {!a.launchUrl && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Launch URL not set</span>}
                            {a.roles.map((r) => (
                              <span key={r} className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                                {r}
                              </span>
                            ))}
                          </span>
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        )}
      </main>
      {showPw && <ChangePassword token={user.access_token} email={me?.email ?? ''} onClose={() => setShowPw(false)} />}
    </div>
  );
}

function ChangePassword({ token, onClose }: { token: string; email: string; onClose: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post('/me/password', { currentPassword: current, newPassword: next }, token);
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="pw-h">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="pw-h" className="text-lg font-bold">
          Change password
        </h2>
        {done ? (
          <>
            <div className="mt-4">
              <Alert tone="success">Password changed. For your security you have been signed out of all apps — please sign in again.</Alert>
            </div>
            <Button className="mt-6 w-full" onClick={() => void signOut()}>
              Sign in again
            </Button>
          </>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-4">
            {error && <Alert>{error}</Alert>}
            <Field label="Current password" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
            <Field label="New password" type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} hint={next ? `Strength: ${strength(next).label}` : 'At least 10 characters'} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={busy} disabled={!current || next.length < 10}>
                Change password
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
