import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Alert, Button, Field, Spinner } from '../components/ui';
import { Badge, Card, Modal, PageHeader, Select, TextArea, errMsg, fmtDate, useLoad } from '../components/kit';
import { useAuth } from '../lib/auth';
import { publicConfig } from '../lib/api';
import type { Provider } from './providers';

export interface Application {
  id: string;
  name: string;
  clientId: string;
  description?: string;
  logoUrl?: string;
  launchUrl?: string;
  type: 'web' | 'spa' | 'native' | 'machine';
  status: 'draft' | 'active' | 'maintenance' | 'retired';
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  backchannelLogoutUri?: string;
  roles: string[];
  allowClientCredentials: boolean;
  secretRotatedAt?: string;
  accessPolicy: 'open' | 'restricted';
  defaultRole?: string;
  enabledProviders: string[];
  users?: number;
  requests?: number;
  createdAt?: string;
}

const TYPES = [
  { value: 'web', label: 'Web app with a backend (confidential — gets a client secret)' },
  { value: 'spa', label: 'Single-page app (public — PKCE, no secret)' },
  { value: 'native', label: 'Mobile / desktop app (public — PKCE, no secret)' },
  { value: 'machine', label: 'Machine-to-machine (client credentials only)' },
];
const POLICIES = [
  { value: 'restricted', label: 'Restricted — only users an admin gives access (first sign-in creates a request)' },
  { value: 'open', label: 'Open — anyone who can sign in gets the default role on first use' },
];
const lines = (s: string) =>
  s
    .split(/\r?\n|,/)
    .map((x) => x.trim())
    .filter(Boolean);

/** FR-APP-*: application registry with "+ Add Application". */
export function ApplicationsPage() {
  const [apps, error, reload] = useLoad<Application[]>('/admin/applications');
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ app: Application; secret: string | null } | null>(null);

  return (
    <>
      <PageHeader
        title="Applications"
        description="Consumers — every app that signs people in through SampGuard. Add a new app here; no code change in SampGuard is needed."
        actions={<Button onClick={() => setAdding(true)}>+ Add Application</Button>}
      />
      {error && <Alert>{error}</Alert>}
      {!apps && !error && <Spinner />}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {apps?.map((a) => (
          <Link key={a.id} to={`/applications/${a.id}`}>
            <Card className="h-full transition hover:ring-brand-500">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold">{a.name}</div>
                  <div className="font-mono text-xs text-slate-500">{a.clientId}</div>
                </div>
                <Badge value={a.status} />
              </div>
              <p className="mt-2 text-sm text-slate-600">{a.description || '—'}</p>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                <span>{a.type}</span>
                <span>{a.accessPolicy === 'open' ? 'open to all' : 'restricted'}</span>
                <span>{a.users ?? 0} user(s)</span>
                {(a.requests ?? 0) > 0 && <span className="font-semibold text-amber-700">{a.requests} request(s)</span>}
                <span>{a.redirectUris.length} redirect URI(s)</span>
              </div>
            </Card>
          </Link>
        ))}
      </div>
      {adding && (
        <AddAppModal
          onClose={() => setAdding(false)}
          onCreated={(app, s) => {
            setAdding(false);
            setSecret({ app, secret: s });
            reload();
          }}
        />
      )}
      {secret && <SecretModal app={secret.app} secret={secret.secret} onClose={() => setSecret(null)} />}
    </>
  );
}

function AddAppModal({ onClose, onCreated }: { onClose: () => void; onCreated: (a: Application, secret: string | null) => void }) {
  const { call } = useAuth();
  const [f, setF] = useState({ name: '', clientId: '', description: '', type: 'web', launchUrl: '', redirectUris: '', postLogoutRedirectUris: '', roles: 'Admin, User', accessPolicy: 'restricted' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await call<{ application: Application; clientSecret: string | null }>('/admin/applications', {
        method: 'POST',
        body: JSON.stringify({
          name: f.name,
          clientId: f.clientId || undefined,
          description: f.description || undefined,
          type: f.type,
          launchUrl: f.launchUrl || undefined,
          redirectUris: lines(f.redirectUris),
          postLogoutRedirectUris: lines(f.postLogoutRedirectUris),
          roles: lines(f.roles),
          accessPolicy: f.accessPolicy,
        }),
      });
      onCreated({ ...res.application, id: (res.application as unknown as { _id?: string })._id ?? res.application.id }, res.clientSecret);
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }

  return (
    <Modal title="Add application" onClose={onClose} wide>
      <div className="grid gap-4 sm:grid-cols-2">
        {error && (
          <div className="sm:col-span-2">
            <Alert>{error}</Alert>
          </div>
        )}
        <Field label="Name" required value={f.name} onChange={(e) => set('name')(e.target.value)} placeholder="SampNext" />
        <Field label="Client ID" value={f.clientId} onChange={(e) => set('clientId')(e.target.value.toLowerCase())} placeholder="auto from name" hint="Lowercase letters, numbers, dashes" />
        <div className="sm:col-span-2">
          <Select label="Application type" value={f.type} onChange={set('type')} options={TYPES} />
        </div>
        <div className="sm:col-span-2">
          <Field label="Description" value={f.description} onChange={(e) => set('description')(e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <Field label="Launch URL" value={f.launchUrl} onChange={(e) => set('launchUrl')(e.target.value)} placeholder="https://app.sampledge.com" hint="Opened from the Super Workspace tile" />
        </div>
        {f.type !== 'machine' && (
          <>
            <div className="sm:col-span-2">
              <TextArea label="Redirect URIs (one per line)" value={f.redirectUris} onChange={set('redirectUris')} hint="Exact match, e.g. https://sampnext.sampledge.com/auth/callback" />
            </div>
            <div className="sm:col-span-2">
              <TextArea label="Post-logout redirect URIs (optional)" value={f.postLogoutRedirectUris} onChange={set('postLogoutRedirectUris')} rows={2} />
            </div>
          </>
        )}
        <div className="sm:col-span-2">
          <Field label="Roles in this app (comma separated)" value={f.roles} onChange={(e) => set('roles')(e.target.value)} hint="Sent to the app in the app_roles claim" />
        </div>
        <div className="sm:col-span-2">
          <Select label="Who can use it" value={f.accessPolicy} onChange={set('accessPolicy')} options={POLICIES} />
        </div>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={f.name.trim().length < 2 || lines(f.roles).length === 0}>
            Create application
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function SecretModal({ app, secret, onClose }: { app: Application; secret: string | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [issuer, setIssuer] = useState('');
  useEffect(() => {
    void publicConfig().then((c) => setIssuer(c.issuer));
  }, []);
  const env = `SAMPGUARD_ISSUER=${issuer}\nSAMPGUARD_CLIENT_ID=${app.clientId}\n${secret ? `SAMPGUARD_CLIENT_SECRET=${secret}\n` : ''}SAMPGUARD_SCOPE=openid profile email entitlements access`;
  return (
    <Modal title={`${app.name} is ready`} onClose={onClose} wide>
      {secret ? (
        <Alert tone="info">
          Copy the client secret now. <strong>It will not be shown again</strong> — SampGuard stores only a hash of it. Share it with the app's developers through a secure channel.
        </Alert>
      ) : (
        <Alert tone="info">This is a public client (PKCE) — it has no secret.</Alert>
      )}
      <pre className="mt-4 overflow-x-auto rounded-lg bg-slate-900 p-4 text-xs text-slate-100">{env}</pre>
      <div className="mt-4 flex justify-between gap-2">
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(env).then(() => setCopied(true));
          }}
        >
          {copied ? 'Copied ✓' : 'Copy settings'}
        </Button>
        <Button onClick={onClose}>Done</Button>
      </div>
      <p className="mt-4 text-xs text-slate-500">The app starts as “draft”. Set it to “active” when it is ready. Then choose its login methods and give users access (or make it open).</p>
    </Modal>
  );
}

export function ApplicationDetailPage() {
  const { id = '' } = useParams();
  const { call } = useAuth();
  const [app, error, reload] = useLoad<Application>(`/admin/applications/${id}`);
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [providers] = useLoad<Provider[]>('/admin/providers');

  if (error) return <Alert>{error}</Alert>;
  if (!app) return <Spinner />;

  const form = edit ?? {
    name: app.name,
    description: app.description ?? '',
    status: app.status,
    launchUrl: app.launchUrl ?? '',
    logoUrl: app.logoUrl ?? '',
    redirectUris: app.redirectUris.join('\n'),
    postLogoutRedirectUris: app.postLogoutRedirectUris.join('\n'),
    backchannelLogoutUri: app.backchannelLogoutUri ?? '',
    roles: app.roles.join(', '),
    accessPolicy: app.accessPolicy ?? 'restricted',
    defaultRole: app.defaultRole ?? '',
    enabledProviders: (app.enabledProviders ?? []).join(','),
  };
  const set = (k: string) => (v: string) => setEdit({ ...form, [k]: v });

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await call(`/admin/applications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name,
          description: form.description,
          status: form.status,
          launchUrl: form.launchUrl,
          logoUrl: form.logoUrl,
          redirectUris: lines(form.redirectUris ?? ''),
          postLogoutRedirectUris: lines(form.postLogoutRedirectUris ?? ''),
          backchannelLogoutUri: form.backchannelLogoutUri,
          roles: lines(form.roles ?? ''),
          accessPolicy: form.accessPolicy,
          defaultRole: form.defaultRole || undefined,
          enabledProviders: lines(form.enabledProviders ?? ''),
        }),
      });
      setEdit(null);
      setMsg({ tone: 'success', text: 'Saved. Changes apply to new sign-ins immediately.' });
      reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errMsg(e) });
    } finally {
      setBusy(false);
    }
  }

  async function rotate() {
    if (!window.confirm('Generate a new client secret? The old secret stops working immediately.')) return;
    try {
      const r = await call<{ clientSecret: string }>(`/admin/applications/${id}/rotate-secret`, { method: 'POST' });
      setSecret(r.clientSecret);
      reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errMsg(e) });
    }
  }

  return (
    <>
      <PageHeader
        title={app.name}
        description={`Client ID: ${app.clientId} · ${app.type}`}
        actions={
          <>
            {(app.type === 'web' || app.type === 'machine') && (
              <Button variant="secondary" onClick={rotate}>
                {app.secretRotatedAt ? 'Rotate secret' : 'Generate secret'}
              </Button>
            )}
            <Link to="/applications" className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100">
              ← All apps
            </Link>
          </>
        }
      />
      {msg && (
        <div className="mb-4">
          <Alert tone={msg.tone}>{msg.text}</Alert>
        </div>
      )}
      {app.status === 'draft' && app.redirectUris.length === 0 && app.type !== 'machine' && (
        <div className="mb-4">
          <Alert tone="info">Add the app's redirect URI{app.type === 'web' ? ' and generate a client secret' : ''}, then set the status to “active”.</Alert>
        </div>
      )}
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" value={form.name} onChange={(e) => set('name')(e.target.value)} />
          <Select
            label="Status"
            value={form.status ?? 'draft'}
            onChange={set('status')}
            options={['draft', 'active', 'maintenance', 'retired'].map((s) => ({ value: s, label: s }))}
          />
          <div className="sm:col-span-2">
            <Field label="Description" value={form.description} onChange={(e) => set('description')(e.target.value)} />
          </div>
          <Field label="Launch URL" value={form.launchUrl} onChange={(e) => set('launchUrl')(e.target.value)} />
          <Field label="Logo URL" value={form.logoUrl} onChange={(e) => set('logoUrl')(e.target.value)} />
          {app.type !== 'machine' && (
            <>
              <TextArea label="Redirect URIs (one per line)" value={form.redirectUris ?? ''} onChange={set('redirectUris')} />
              <TextArea label="Post-logout redirect URIs" value={form.postLogoutRedirectUris ?? ''} onChange={set('postLogoutRedirectUris')} />
              <div className="sm:col-span-2">
                <Field label="Back-channel logout URI (optional)" value={form.backchannelLogoutUri} onChange={(e) => set('backchannelLogoutUri')(e.target.value)} />
              </div>
            </>
          )}
          <div className="sm:col-span-2">
            <Field label="Roles (comma separated)" value={form.roles} onChange={(e) => set('roles')(e.target.value)} />
          </div>
        </div>
        <h2 className="mt-8 font-semibold">Access</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Select label="Who can use it" value={form.accessPolicy ?? 'restricted'} onChange={set('accessPolicy')} options={POLICIES} />
          </div>
          <Select
            label="Default role (open apps and approvals)"
            value={form.defaultRole ?? ''}
            onChange={set('defaultRole')}
            options={[{ value: '', label: `First role (${lines(form.roles ?? '')[0] ?? '—'})` }, ...lines(form.roles ?? '').map((r) => ({ value: r, label: r }))]}
          />
          <div className="flex items-end gap-4 text-sm">
            <Link className="font-semibold text-brand-600 hover:underline" to={`/users?app=${app.clientId}`}>
              {app.users ?? 0} user(s)
            </Link>
            <Link className="font-semibold text-amber-700 hover:underline" to={`/users?app=${app.clientId}&access=requested`}>
              {app.requests ?? 0} pending request(s)
            </Link>
          </div>
        </div>
        <h2 className="mt-8 font-semibold">Login methods shown on this app's sign-in page</h2>
        <p className="mt-1 text-xs text-slate-500">None ticked = every login method that is switched on. Manage the methods themselves under Login methods.</p>
        <div className="mt-3 flex flex-wrap gap-3">
          {!providers && <Spinner />}
          {providers?.map((p) => {
            const chosen = lines(form.enabledProviders ?? '');
            const on = chosen.includes(p.key);
            return (
              <label key={p.key} className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1 ${on ? 'bg-brand-50 ring-brand-500' : 'ring-slate-200'}`}>
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand-600"
                  checked={on}
                  onChange={(e) => set('enabledProviders')((e.target.checked ? [...chosen, p.key] : chosen.filter((k) => k !== p.key)).join(','))}
                />
                {p.displayName}
                {!p.enabled && <span className="text-xs text-slate-400">(off)</span>}
              </label>
            );
          })}
        </div>
        <div className="mt-6 flex items-center justify-between">
          <p className="text-xs text-slate-500">Secret last generated: {fmtDate(app.secretRotatedAt)}</p>
          <Button onClick={save} loading={busy} disabled={!edit}>
            Save changes
          </Button>
        </div>
      </Card>
      {secret && <SecretModal app={app} secret={secret} onClose={() => setSecret(null)} />}
    </>
  );
}
