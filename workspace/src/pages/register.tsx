import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ApiError, post, publicConfig } from '../lib/api';
import { Alert, AuthLayout, Button, Field, Spinner } from '../components/ui';

/**
 * Email sign-up: name + email only. SampGuard emails a link to set a password.
 * The reply is always the same, so this page cannot reveal whether an email
 * is already registered. Which apps the person may use is decided per app
 * (open or restricted) — not here.
 */
export function RegisterPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [form, setForm] = useState({ name: '', email: '', website: '' });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    publicConfig()
      .then((c) => setEnabled(c.signupEnabled))
      .catch(() => setEnabled(false));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await post<{ message: string }>('/signup', form);
      setDone(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not submit. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (enabled === null) return <Spinner />;
  if (!enabled)
    return (
      <AuthLayout title="Sign-up is closed" subtitle="Accounts are created by an administrator.">
        <Link to="/" className="text-sm font-semibold text-brand-600 hover:underline">
          Back to sign in →
        </Link>
      </AuthLayout>
    );
  if (done)
    return (
      <AuthLayout title="Check your inbox">
        <Alert tone="success">{done}</Alert>
      </AuthLayout>
    );

  return (
    <AuthLayout title="Create your account" subtitle="One account for every Sampledge app. We'll email you a link to set your password.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Field label="Full name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" />
        <Field label="Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" />
        {/* Honeypot — hidden from people, filled by bots. */}
        <div className="hidden" aria-hidden="true">
          <label>
            Website <input tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
          </label>
        </div>
        <Button type="submit" loading={busy} className="w-full" disabled={form.name.trim().length < 2 || !form.email.includes('@')}>
          Create account
        </Button>
      </form>
      <Link to="/" className="mt-6 inline-block text-sm font-medium text-slate-500 hover:text-slate-800">
        Already have an account? Sign in
      </Link>
    </AuthLayout>
  );
}
