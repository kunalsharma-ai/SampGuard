import { useState } from 'react';
import { Alert, Button, Field, Spinner } from '../components/ui';
import { Card, Modal, PageHeader, Select, errMsg, useLoad } from '../components/kit';
import { useAuth } from '../lib/auth';

type Need = 'clientId' | 'secret' | 'tenant' | 'teamId' | 'keyId' | 'dataCenter' | 'issuer';
interface CatalogItem {
  type: string;
  label: string;
  needs: Need[];
  docs: string;
  scopes: string;
}
export interface Provider {
  id: string;
  key: string;
  type: string;
  label: string;
  displayName: string;
  enabled: boolean;
  order: number;
  allowSignup: boolean;
  clientId?: string;
  hasSecret: boolean;
  secretUpdatedAt?: string;
  settings?: { tenant?: string; teamId?: string; keyId?: string; dataCenter?: string; issuer?: string; scopes?: string; trustEmail?: boolean };
  callbackUrl: string | null;
  missing: Need[];
  apps: { clientId: string; name: string }[];
}

const NEED_LABEL: Record<Need, string> = {
  clientId: 'Client ID',
  secret: 'Client secret',
  tenant: 'Tenant',
  teamId: 'Team ID',
  keyId: 'Key ID',
  dataCenter: 'Data centre',
  issuer: 'Issuer URL',
};
const ZOHO_DCS = ['com', 'in', 'eu', 'com.au', 'jp', 'ca', 'sa', 'uk'];

/** Login methods: turn on/off, rename, reorder, credentials (write-only). */
export function ProvidersPage() {
  const { call } = useAuth();
  const [list, error, reload] = useLoad<Provider[]>('/admin/providers');
  const [catalog] = useLoad<CatalogItem[]>('/admin/providers/catalog');
  const [editing, setEditing] = useState<Provider | null>(null);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: 'success', text: ok });
      reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errMsg(e) });
    }
  }
  const move = (i: number, d: -1 | 1) => {
    if (!list) return;
    const keys = list.map((p) => p.key);
    const j = i + d;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j]!, keys[i]!];
    void run(() => call('/admin/providers/reorder', { method: 'POST', body: JSON.stringify({ keys }) }), 'Order saved — sign-in pages show buttons in this order.');
  };

  return (
    <>
      <PageHeader
        title="Login methods"
        description="Ways people can sign in. Turn each on or off, rename the button, change the order, and choose which apps show it (in the app's settings). Secrets are stored encrypted and never shown again."
        actions={<Button onClick={() => setAdding(true)}>+ Add login method</Button>}
      />
      {msg && (
        <div className="mb-4">
          <Alert tone={msg.tone}>{msg.text}</Alert>
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      {!list && !error && <Spinner />}
      <div className="space-y-3">
        {list?.map((p, i) => (
          <Card key={p.key} className="!p-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex flex-col">
                <button aria-label={`Move ${p.displayName} up`} className="px-1 text-slate-400 hover:text-slate-900 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)}>
                  ▲
                </button>
                <button aria-label={`Move ${p.displayName} down`} className="px-1 text-slate-400 hover:text-slate-900 disabled:opacity-30" disabled={i === list.length - 1} onClick={() => move(i, 1)}>
                  ▼
                </button>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{p.displayName}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">{p.label}</span>
                  {!p.allowSignup && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">existing users only</span>}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {p.missing.length ? (
                    <span className="text-amber-700">Needs: {p.missing.map((m) => NEED_LABEL[m]).join(', ')}</span>
                  ) : (
                    <>Shown in {p.apps.length} app(s){p.type !== 'password' && ` · secret ${p.hasSecret ? 'stored' : 'missing'}`}</>
                  )}
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  role="switch"
                  className="h-5 w-5 accent-brand-600"
                  checked={p.enabled}
                  onChange={(e) =>
                    void run(() => call(`/admin/providers/${p.key}`, { method: 'PATCH', body: JSON.stringify({ enabled: e.target.checked }) }), e.target.checked ? `${p.displayName} is on.` : `${p.displayName} is off.`)
                  }
                />
                {p.enabled ? 'On' : 'Off'}
              </label>
              <Button variant="secondary" onClick={() => setEditing(p)}>
                Configure
              </Button>
            </div>
          </Card>
        ))}
      </div>
      {editing && (
        <ProviderModal
          provider={editing}
          catalog={catalog?.find((c) => c.type === editing.type)}
          onClose={() => setEditing(null)}
          onSaved={(t) => {
            setEditing(null);
            setMsg({ tone: 'success', text: t });
            reload();
          }}
        />
      )}
      {adding && catalog && (
        <AddModal
          catalog={catalog.filter((c) => c.type !== 'password')}
          onClose={() => setAdding(false)}
          onCreated={(p) => {
            setAdding(false);
            reload();
            setEditing(p);
          }}
        />
      )}
    </>
  );
}

function AddModal({ catalog, onClose, onCreated }: { catalog: CatalogItem[]; onClose: () => void; onCreated: (p: Provider) => void }) {
  const { call } = useAuth();
  const [type, setType] = useState(catalog[0]?.type ?? 'google');
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    setError(null);
    try {
      const p = await call<Provider>('/admin/providers', { method: 'POST', body: JSON.stringify({ type, key: key || undefined }) });
      onCreated(p);
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }
  return (
    <Modal title="Add login method" onClose={onClose}>
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Select label="Provider" value={type} onChange={setType} options={catalog.map((c) => ({ value: c.type, label: c.label }))} />
        <Field
          label="Key (optional)"
          value={key}
          onChange={(e) => setKey(e.target.value.toLowerCase())}
          placeholder={type}
          hint="Only needed to add the same provider twice, e.g. a second company SSO: acme-sso. It becomes part of the callback URL."
        />
        <p className="text-xs text-slate-500">It is added switched off. Fill in the credentials, then turn it on.</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={create} loading={busy}>
            Add
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ProviderModal({ provider: p, catalog, onClose, onSaved }: { provider: Provider; catalog?: CatalogItem; onClose: () => void; onSaved: (msg: string) => void }) {
  const { call, isSuperAdmin } = useAuth();
  const needs = new Set(catalog?.needs ?? []);
  const [f, setF] = useState({
    displayName: p.displayName,
    allowSignup: p.allowSignup,
    clientId: p.clientId ?? '',
    secret: '',
    tenant: p.settings?.tenant ?? 'common',
    teamId: p.settings?.teamId ?? '',
    keyId: p.settings?.keyId ?? '',
    dataCenter: p.settings?.dataCenter ?? 'com',
    issuer: p.settings?.issuer ?? '',
    scopes: p.settings?.scopes ?? '',
    trustEmail: Boolean(p.settings?.trustEmail),
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; checks: { name: string; ok: boolean; detail?: string }[] } | null>(null);
  const [copied, setCopied] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const settings: Record<string, unknown> = { trustEmail: f.trustEmail };
      if (needs.has('tenant')) settings.tenant = f.tenant;
      if (needs.has('teamId')) settings.teamId = f.teamId;
      if (needs.has('keyId')) settings.keyId = f.keyId;
      if (needs.has('dataCenter')) settings.dataCenter = f.dataCenter;
      if (needs.has('issuer')) {
        settings.issuer = f.issuer;
        settings.scopes = f.scopes;
      }
      await call(`/admin/providers/${p.key}`, {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: f.displayName,
          allowSignup: f.allowSignup,
          ...(p.type === 'password' ? {} : { clientId: f.clientId, settings, ...(f.secret ? { secret: f.secret } : {}) }),
        }),
      });
      onSaved(`${f.displayName} saved.`);
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }
  async function runTest() {
    setTest(null);
    try {
      setTest(await call(`/admin/providers/${p.key}/test`, { method: 'POST' }));
    } catch (e) {
      setError(errMsg(e));
    }
  }
  async function remove() {
    if (!window.confirm(`Delete ${p.displayName}? People who used it must sign in another way.`)) return;
    try {
      await call(`/admin/providers/${p.key}`, { method: 'DELETE' });
      onSaved(`${p.displayName} deleted.`);
    } catch (e) {
      setError(errMsg(e));
    }
  }

  return (
    <Modal title={`${p.label} · ${p.key}`} onClose={onClose} wide>
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Button text" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} />
          <label className="flex items-center gap-2 pt-7 text-sm font-medium">
            <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={f.allowSignup} onChange={(e) => setF({ ...f, allowSignup: e.target.checked })} />
            New people may create an account with it
          </label>
        </div>
        {p.type !== 'password' && (
          <>
            {p.callbackUrl && (
              <div>
                <div className="text-sm font-medium text-slate-700">Redirect / callback URL — register this with {p.label}</div>
                <div className="mt-1.5 flex gap-2">
                  <code className="flex-1 overflow-x-auto rounded-lg bg-slate-100 px-3 py-2 text-xs">{p.callbackUrl}</code>
                  <Button variant="secondary" onClick={() => void navigator.clipboard.writeText(p.callbackUrl!).then(() => setCopied(true))}>
                    {copied ? 'Copied ✓' : 'Copy'}
                  </Button>
                </div>
              </div>
            )}
            {catalog?.docs && <p className="text-xs text-slate-500">Get the values from: {catalog.docs}</p>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={p.type === 'apple' ? 'Services ID' : 'Client ID'} value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} />
              {needs.has('tenant') && <Field label="Tenant" value={f.tenant} onChange={(e) => setF({ ...f, tenant: e.target.value })} hint="common = any Microsoft account; your tenant ID = only your company" />}
              {needs.has('teamId') && <Field label="Team ID" value={f.teamId} onChange={(e) => setF({ ...f, teamId: e.target.value.toUpperCase() })} />}
              {needs.has('keyId') && <Field label="Key ID" value={f.keyId} onChange={(e) => setF({ ...f, keyId: e.target.value.toUpperCase() })} />}
              {needs.has('dataCenter') && <Select label="Data centre" value={f.dataCenter} onChange={(v) => setF({ ...f, dataCenter: v })} options={ZOHO_DCS.map((d) => ({ value: d, label: `zoho.${d}` }))} />}
              {needs.has('issuer') && <Field label="Issuer URL" value={f.issuer} onChange={(e) => setF({ ...f, issuer: e.target.value })} placeholder="https://login.company.com" />}
              {needs.has('issuer') && <Field label="Scopes (optional)" value={f.scopes} onChange={(e) => setF({ ...f, scopes: e.target.value })} placeholder="openid email profile" />}
            </div>
            <label className="block text-sm font-medium text-slate-700">
              {p.type === 'apple' ? 'Private key (.p8 file contents)' : 'Client secret'}
              <textarea
                rows={p.type === 'apple' ? 5 : 1}
                value={f.secret}
                onChange={(e) => setF({ ...f, secret: e.target.value })}
                autoComplete="off"
                spellCheck={false}
                placeholder={p.hasSecret ? '•••••••• stored encrypted — paste a new one only to replace it' : 'paste here'}
                className="mt-1.5 block w-full rounded-lg border-0 px-3 py-2.5 font-mono text-xs ring-1 ring-slate-300 focus:ring-2 focus:ring-brand-600"
              />
              <span className="mt-1 block text-xs font-normal text-slate-500">Write-only. Encrypted on the server and never sent back to any browser.</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={f.trustEmail} onChange={(e) => setF({ ...f, trustEmail: e.target.checked })} />
              <span>
                <span className="font-medium">Trust email addresses from this provider</span>
                <span className="block text-xs text-slate-500">Only for your own company directory (single tenant). When off, an unverified email is never linked to an existing account.</span>
              </span>
            </label>
            {test && (
              <Alert tone={test.ok ? 'success' : 'error'}>
                <ul className="space-y-1">
                  {test.checks.map((c) => (
                    <li key={c.name}>
                      {c.ok ? '✓' : '✗'} {c.name}
                      {c.detail ? ` — ${c.detail}` : ''}
                    </li>
                  ))}
                </ul>
              </Alert>
            )}
          </>
        )}
        <div className="flex flex-wrap justify-between gap-2">
          <div className="flex gap-2">
            {p.type !== 'password' && (
              <Button variant="secondary" onClick={runTest}>
                Test
              </Button>
            )}
            {p.type !== 'password' && isSuperAdmin && (
              <Button variant="danger" onClick={remove}>
                Delete
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} loading={busy}>
              Save
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
