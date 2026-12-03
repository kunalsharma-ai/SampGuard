import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError, post } from '../lib/api';
import { signIn } from '../lib/auth';
import { Alert, AuthLayout, Button, Field } from '../components/ui';

export function strength(pw: string): { score: number; label: string } {
  let score = 0;
  if (pw.length >= 10) score++;
  if (pw.length >= 14) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  return { score, label: ['Too short', 'Weak', 'Fair', 'Good', 'Strong', 'Excellent'][score] ?? '' };
}

/** FR-REG-06: set a password with the single-use activation link. */
export function ActivatePage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const s = strength(password);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) return setError('The two passwords do not match.');
    setError(null);
    setBusy(true);
    try {
      await post('/activation', { token, password });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Activation failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!token)
    return (
      <AuthLayout title="Activation link missing">
        <Alert>Open the activation link from your email.</Alert>
      </AuthLayout>
    );

  if (done)
    return (
      <AuthLayout title="Your account is active 🎉" subtitle="You can now sign in to your Super Workspace and every app your company has access to.">
        <Button className="w-full" onClick={() => void signIn('/')}>
          Sign in now
        </Button>
      </AuthLayout>
    );

  return (
    <AuthLayout title="Activate your account" subtitle="Choose a password. Use at least 10 characters — a short phrase is easy to remember and hard to guess.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <div>
          <Field label="New password" type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="mt-2 flex gap-1" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${i < s.score ? (s.score >= 4 ? 'bg-emerald-500' : s.score >= 2 ? 'bg-amber-400' : 'bg-rose-400') : 'bg-slate-200'}`} />
            ))}
          </div>
          {password && <p className="mt-1 text-xs text-slate-500">Strength: {s.label}</p>}
        </div>
        <Field label="Confirm password" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <Button type="submit" loading={busy} className="w-full" disabled={password.length < 10 || !confirm}>
          Activate account
        </Button>
      </form>
    </AuthLayout>
  );
}
