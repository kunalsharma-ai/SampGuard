import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, ApiError, post } from '../lib/api';
import { Alert, AuthLayout, Button, Field, Spinner } from '../components/ui';

interface Details {
  uid: string;
  prompt: string;
  client: { id: string; name: string; logoUri: string | null };
  loginHint: string | null;
  providers: { key: string; type: string; displayName: string }[];
}

const MARK: Record<string, string> = { google: 'G', microsoft: '⊞', linkedin: 'in', apple: '', facebook: 'f', github: '⌥', x: '𝕏', zoho: 'Z', oidc: '⎈' };

/** Login screen for an OIDC interaction (/signin?uid=…). */
export function SignInPage() {
  const [params] = useSearchParams();
  const uid = params.get('uid') ?? '';
  const [details, setDetails] = useState<Details | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(params.get('message'));
  const [noAccess, setNoAccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!uid) {
      setLoadError('This page must be opened from an application sign-in. Go back to the app and click “Sign in”.');
      return;
    }
    api<Details>(`/interaction/${encodeURIComponent(uid)}/details`)
      .then((d) => {
        setDetails(d);
        if (d.loginHint) setEmail(d.loginHint);
      })
      .catch((e: unknown) => setLoadError(e instanceof ApiError ? e.message : 'Could not load the sign-in request.'));
  }, [uid]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { redirectTo } = await post<{ redirectTo: string }>(`/interaction/${encodeURIComponent(uid)}/login`, { email, password });
      window.location.assign(redirectTo);
    } catch (err) {
      setBusy(false);
      setPassword('');
      if (err instanceof ApiError && err.code === 'ACCESS_DENIED') setNoAccess(err.message);
      else setError(err instanceof ApiError ? err.message : 'Sign-in failed. Please try again.');
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      const { redirectTo } = await post<{ redirectTo: string }>(`/interaction/${encodeURIComponent(uid)}/abort`, {});
      window.location.assign(redirectTo);
    } catch {
      window.location.assign('/');
    }
  }

  if (loadError || !uid)
    return (
      <AuthLayout title="Sign-in link expired">
        <Alert>{params.get('message') ?? loadError}</Alert>
        <Link to="/" className="mt-6 inline-block text-sm font-semibold text-brand-600 hover:underline">
          Go to your workspace →
        </Link>
      </AuthLayout>
    );
  if (!details) return <Spinner />;
  const hasPassword = details.providers.some((p) => p.type === 'password');
  const social = details.providers.filter((p) => p.type !== 'password');

  if (noAccess)
    return (
      <AuthLayout title="No access to this app" subtitle={noAccess}>
        <p className="text-sm text-slate-600">Ask your company administrator to give you access, or sign in with a different account.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button onClick={() => setNoAccess(null)}>Use another account</Button>
          <Button variant="secondary" onClick={cancel} loading={busy}>
            Back to {details.client.name}
          </Button>
        </div>
      </AuthLayout>
    );

  return (
    <AuthLayout
      title="Sign in"
      subtitle={
        <>
          to continue to <strong className="text-slate-900">{details.client.name}</strong>
        </>
      }
    >
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}
      {social.length > 0 && (
        <div className="space-y-2">
          {social.map((p) => (
            <a
              key={p.key}
              href={`/api/v1/interaction/${encodeURIComponent(uid)}/federated/${encodeURIComponent(p.key)}`}
              className="flex w-full items-center justify-center gap-3 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50"
            >
              <span aria-hidden="true" className="w-5 text-center font-bold">
                {MARK[p.type] ?? '→'}
              </span>
              Continue with {p.displayName}
            </a>
          ))}
        </div>
      )}
      {social.length > 0 && hasPassword && (
        <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
          <span className="h-px flex-1 bg-slate-200" /> or use email <span className="h-px flex-1 bg-slate-200" />
        </div>
      )}
      {hasPassword && (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus={!email} />
          <Field
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus={Boolean(email)}
          />
          <Button type="submit" loading={busy} className="w-full" disabled={!email || !password}>
            Sign in
          </Button>
        </form>
      )}
      <div className="mt-6 flex items-center justify-between text-sm">
        <button type="button" onClick={cancel} className="font-medium text-slate-500 hover:text-slate-800">
          Cancel
        </button>
        {hasPassword && (
          <Link to="/register" className="font-semibold text-brand-600 hover:underline">
            New here? Create an account
          </Link>
        )}
      </div>
      <p className="mt-8 border-t border-slate-100 pt-4 text-xs text-slate-500">
        One account for every Sampledge app. Forgot your password? Contact your administrator (self-service reset is coming soon).
      </p>
    </AuthLayout>
  );
}

/** Shown when an already signed-in user opens an app they are not entitled to. */
export function NoAccessPage() {
  const [params] = useSearchParams();
  const uid = params.get('uid') ?? '';
  const app = params.get('app') ?? 'this application';
  const message = params.get('message') ?? `Your account does not have access to ${app}.`;
  const [busy, setBusy] = useState(false);

  async function back() {
    setBusy(true);
    try {
      const { redirectTo } = await post<{ redirectTo: string }>(`/interaction/${encodeURIComponent(uid)}/abort`, {});
      window.location.assign(redirectTo);
    } catch {
      window.location.assign('/');
    }
  }

  return (
    <AuthLayout title="No access to this app" subtitle={message}>
      <p className="text-sm text-slate-600">If you need it, ask a SampGuard administrator, or sign in with a different account.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link to={`/signin?uid=${encodeURIComponent(uid)}`} className="inline-flex items-center rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          Use another account
        </Link>
        <Button variant="secondary" onClick={back} loading={busy}>
          Back to {app}
        </Button>
      </div>
    </AuthLayout>
  );
}
