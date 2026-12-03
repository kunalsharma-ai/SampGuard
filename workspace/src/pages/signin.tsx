import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, ApiError, post } from '../lib/api';
import { Alert, AuthLayout, Button, Field, Spinner } from '../components/ui';

interface Details {
  uid: string;
  prompt: string;
  client: { id: string; name: string; logoUri: string | null };
  loginHint: string | null;
}

/** Login screen for an OIDC interaction (/signin?uid=…). */
export function SignInPage() {
  const [params] = useSearchParams();
  const uid = params.get('uid') ?? '';
  const [details, setDetails] = useState<Details | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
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
      if (err instanceof ApiError && err.code === 'ENTITLEMENT_DENIED') setNoAccess(err.message);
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

  if (loadError)
    return (
      <AuthLayout title="Sign-in link expired">
        <Alert>{loadError}</Alert>
        <Link to="/" className="mt-6 inline-block text-sm font-semibold text-brand-600 hover:underline">
          Go to your workspace →
        </Link>
      </AuthLayout>
    );
  if (!details) return <Spinner />;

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
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Field label="Work email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus={!email} />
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
      <div className="mt-6 flex items-center justify-between text-sm">
        <button type="button" onClick={cancel} className="font-medium text-slate-500 hover:text-slate-800">
          Cancel
        </button>
        <Link to="/register" className="font-semibold text-brand-600 hover:underline">
          New to Sampledge? Get started
        </Link>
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
    <AuthLayout title="No access to this app" subtitle={`Your account does not have access to ${app}.`}>
      <p className="text-sm text-slate-600">Ask your company administrator to give you access, or sign in with a different account.</p>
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
