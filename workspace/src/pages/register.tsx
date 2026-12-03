import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, ApiError, post } from '../lib/api';
import { Alert, AuthLayout, Button, Field, Spinner } from '../components/ui';

interface CatalogApp {
  clientId: string;
  name: string;
  description: string;
}

const SIZES = ['1–10', '11–50', '51–200', '201–1,000', '1,000+'];

/** FR-REG-01: website sign-up (also embeddable: sampledge.com can link here). */
export function RegisterPage() {
  const [catalog, setCatalog] = useState<CatalogApp[]>([]);
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', company: '', country: '', industry: '', companySize: '', message: '', website: '' });
  const [apps, setApps] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<CatalogApp[]>('/catalog').then(setCatalog).catch(() => setCatalog([]));
  }, []);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setErrors({});
    setBusy(true);
    try {
      const res = await post<{ message: string }>('/registrations', { ...form, appsOfInterest: apps, consent });
      setDone(res.message);
    } catch (err) {
      if (err instanceof ApiError && Array.isArray(err.details)) {
        const fe: Record<string, string> = {};
        for (const d of err.details as { path: string; message: string }[]) fe[d.path] ??= d.message;
        setErrors(fe);
      }
      setError(err instanceof ApiError ? err.message : 'Could not submit. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <AuthLayout title="Check your inbox" subtitle={done}>
        <Alert tone="success">We sent a confirmation link to {form.email}. After you confirm, our team will review your request and email you an activation link.</Alert>
      </AuthLayout>
    );

  return (
    <AuthLayout wide title="Create your Sampledge account" subtitle="Tell us about your company. Our team will review your request and send your login details.">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        {error && (
          <div className="sm:col-span-2">
            <Alert>{error}</Alert>
          </div>
        )}
        <Field label="Full name" required value={form.fullName} onChange={set('fullName')} error={errors.fullName} autoComplete="name" />
        <Field label="Work email" type="email" required value={form.email} onChange={set('email')} error={errors.email} autoComplete="email" />
        <Field label="Company" required value={form.company} onChange={set('company')} error={errors.company} autoComplete="organization" />
        <Field label="Country" required value={form.country} onChange={set('country')} error={errors.country} autoComplete="country-name" />
        <Field label="Phone" type="tel" value={form.phone} onChange={set('phone')} error={errors.phone} autoComplete="tel" />
        <Field label="Industry" value={form.industry} onChange={set('industry')} error={errors.industry} placeholder="e.g. Market research" />
        <div>
          <label htmlFor="size" className="block text-sm font-medium text-slate-700">
            Company size
          </label>
          <select
            id="size"
            value={form.companySize}
            onChange={set('companySize')}
            className="mt-1.5 block w-full rounded-lg border-0 px-3 py-2.5 text-sm ring-1 ring-slate-300 focus:ring-2 focus:ring-brand-600"
          >
            <option value="">Select…</option>
            {SIZES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        {/* Honeypot — hidden from people, visible to bots. */}
        <div className="hidden" aria-hidden="true">
          <label>
            Website <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} />
          </label>
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="text-sm font-medium text-slate-700">Which apps are you interested in?</legend>
          {catalog.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">Loading apps…</p>
          ) : (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {catalog.map((a) => (
                <label key={a.clientId} className="flex cursor-pointer items-start gap-3 rounded-lg p-3 ring-1 ring-slate-200 hover:bg-slate-50 has-[:checked]:bg-brand-50 has-[:checked]:ring-brand-500">
                  <input
                    type="checkbox"
                    className="mt-1 accent-brand-600"
                    checked={apps.includes(a.clientId)}
                    onChange={(e) => setApps((x) => (e.target.checked ? [...x, a.clientId] : x.filter((y) => y !== a.clientId)))}
                  />
                  <span>
                    <span className="block text-sm font-semibold">{a.name}</span>
                    <span className="block text-xs text-slate-500">{a.description}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <div className="sm:col-span-2">
          <label htmlFor="msg" className="block text-sm font-medium text-slate-700">
            Anything else we should know?
          </label>
          <textarea
            id="msg"
            rows={3}
            maxLength={2000}
            value={form.message}
            onChange={set('message')}
            className="mt-1.5 block w-full rounded-lg border-0 px-3 py-2.5 text-sm ring-1 ring-slate-300 focus:ring-2 focus:ring-brand-600"
          />
        </div>
        <label className="flex items-start gap-3 text-sm text-slate-600 sm:col-span-2">
          <input type="checkbox" className="mt-1 accent-brand-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            I agree to the Terms of Service and Privacy Policy, and consent to Sampledge processing my details to set up my account.
            {errors.consent && <span className="block text-rose-600">{errors.consent}</span>}
          </span>
        </label>
        <div className="flex items-center justify-between gap-4 sm:col-span-2">
          <Link to="/" className="text-sm font-medium text-slate-500 hover:text-slate-800">
            Already have an account? Sign in
          </Link>
          <Button type="submit" loading={busy} disabled={!consent}>
            Submit request
          </Button>
        </div>
      </form>
    </AuthLayout>
  );
}

/** FR-REG-04: email confirmation link target. */
export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);
  useEffect(() => {
    const token = params.get('token') ?? '';
    post<{ message: string }>('/registrations/verify', { token })
      .then((r) => setState({ ok: true, message: r.message }))
      .catch((e: unknown) => setState({ ok: false, message: e instanceof ApiError ? e.message : 'Could not confirm your email.' }));
  }, [params]);
  if (!state) return <Spinner label="Confirming your email…" />;
  return (
    <AuthLayout title={state.ok ? 'Email confirmed' : 'Link not valid'}>
      <Alert tone={state.ok ? 'success' : 'error'}>{state.message}</Alert>
    </AuthLayout>
  );
}
