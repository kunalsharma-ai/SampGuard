import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Alert, Button, Field, Spinner } from '../components/ui';
import { Badge, Card, Modal, PageHeader, Select, Table, errMsg, fmtDate, useLoad } from '../components/kit';
import { useAuth } from '../lib/auth';
import { BlockIpModal, IpBlocksTable, type PickedUser } from './ip-blocks';
import type { Application } from './applications';

interface User {
  id: string;
  email: string;
  name: string;
  status: string;
  consoleRole: string | null;
  avatarUrl?: string;
  lastLoginAt?: string;
  createdAt: string;
  apps?: { clientId: string; status: string }[];
  providers?: string[];
}
interface Paged<T> {
  data: T[];
  meta: { page: number; limit: number; total: number };
}

const STATUSES = ['', 'active', 'pending_activation', 'disabled', 'locked'];
export const ADMIN_ROLES = [
  { value: '', label: 'Not an admin' },
  { value: 'viewer', label: 'Viewer — can look, cannot change' },
  { value: 'admin', label: 'Admin — apps, login methods, users' },
  { value: 'super_admin', label: 'Super admin — everything, incl. other admins' },
];
const roleLabel = (r: string | null) => (r ? r.replace('_', ' ') : '—');

/** Users = people who can sign in. `adminsOnly` shows SampGuard's own internal admins. */
export function UsersPage({ adminsOnly = false }: { adminsOnly?: boolean }) {
  const { call, callPaged, isSuperAdmin } = useAuth();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [clientId, setClientId] = useState(params.get('app') ?? '');
  const [accessStatus, setAccessStatus] = useState(params.get('access') ?? '');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Paged<User> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const inviting = params.get('invite') !== null;
  const [apps] = useLoad<Application[]>('/admin/applications');
  const [selected, setSelected] = useState<Map<string, PickedUser>>(new Map());
  const [blocking, setBlocking] = useState(false);
  const toggle = (u: User) =>
    setSelected((m) => {
      const n = new Map(m);
      if (n.has(u.id)) n.delete(u.id);
      else n.set(u.id, { id: u.id, name: u.name, email: u.email });
      return n;
    });

  useEffect(() => {
    const qs = new URLSearchParams({ page: String(page), limit: '25' });
    if (q) qs.set('q', q);
    if (status) qs.set('status', status);
    if (adminsOnly) qs.set('admins', '1');
    if (clientId) qs.set('clientId', clientId);
    if (accessStatus) qs.set('accessStatus', accessStatus);
    let alive = true;
    callPaged<User>(`/admin/users?${qs}`)
      .then((r) => alive && setResult(r))
      .catch((e: unknown) => alive && setError(errMsg(e)));
    return () => {
      alive = false;
    };
  }, [q, status, clientId, accessStatus, page, tick, adminsOnly, callPaged]);

  const appName = (id: string) => apps?.find((a) => a.clientId === id)?.name ?? id;

  return (
    <>
      <PageHeader
        title={adminsOnly ? 'Admins' : 'Users'}
        description={
          adminsOnly
            ? 'People who run SampGuard itself. Viewer can look, Admin manages apps, login methods and users, Super admin also manages admins.'
            : 'Everyone who can sign in. Each app decides what they can do inside it — here you only control who may open which app.'
        }
        actions={
          <>
            {selected.size > 0 && (
              <Button variant="danger" onClick={() => setBlocking(true)}>
                Block IP for {selected.size} selected
              </Button>
            )}
            {(!adminsOnly || isSuperAdmin) && <Button onClick={() => setParams({ invite: '' })}>{adminsOnly ? '+ Add admin' : '+ Invite user'}</Button>}
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field
          label="Search"
          value={q}
          onChange={(e) => {
            setPage(1);
            setQ(e.target.value);
          }}
          placeholder="Name or email"
        />
        <Select
          label="Status"
          value={status}
          onChange={(v) => {
            setPage(1);
            setStatus(v);
          }}
          options={STATUSES.map((s) => ({ value: s, label: s ? s.replace('_', ' ') : 'All' }))}
        />
        {!adminsOnly && (
          <>
            <Select
              label="App"
              value={clientId}
              onChange={(v) => {
                setPage(1);
                setClientId(v);
              }}
              options={[{ value: '', label: 'Any app' }, ...(apps ?? []).map((a) => ({ value: a.clientId, label: a.name }))]}
            />
            <Select
              label="App access"
              value={accessStatus}
              onChange={(v) => {
                setPage(1);
                setAccessStatus(v);
              }}
              options={[
                { value: '', label: 'Any' },
                { value: 'active', label: 'Has access' },
                { value: 'requested', label: 'Waiting for approval' },
                { value: 'revoked', label: 'Removed' },
              ]}
            />
          </>
        )}
      </div>
      {error && <Alert>{error}</Alert>}
      {!result && !error && <Spinner />}
      {result && (
        <>
          <Table head={['', 'User', 'Status', adminsOnly ? 'Admin role' : 'Apps', 'Signs in with', 'Last login']} empty={result.data.length === 0}>
            {result.data.map((u) => (
              <tr key={u.id} className={`hover:bg-slate-50 ${selected.has(u.id) ? 'bg-brand-50/60' : ''}`}>
                <td className="w-10 px-4 py-3">
                  <input type="checkbox" className="accent-brand-600" aria-label={`Select ${u.name}`} checked={selected.has(u.id)} onChange={() => toggle(u)} />
                </td>
                <td className="px-4 py-3">
                  <Link to={`/users/${u.id}`} className="font-medium text-brand-700 hover:underline">
                    {u.name}
                  </Link>
                  <div className="text-xs text-slate-500">{u.email}</div>
                </td>
                <td className="px-4 py-3">
                  <Badge value={u.status} />
                </td>
                <td className="px-4 py-3 text-xs">
                  {adminsOnly ? (
                    roleLabel(u.consoleRole)
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {(u.apps ?? []).length === 0 && <span className="text-slate-400">—</span>}
                      {(u.apps ?? []).map((a) => (
                        <span key={a.clientId} className={`rounded px-1.5 py-0.5 ring-1 ${a.status === 'active' ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : a.status === 'requested' ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-slate-50 text-slate-400 ring-slate-200 line-through'}`}>
                          {appName(a.clientId)}
                        </span>
                      ))}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">{(u.providers ?? []).join(', ') || 'email'}</td>
                <td className="px-4 py-3 text-xs text-slate-500">{fmtDate(u.lastLoginAt)}</td>
              </tr>
            ))}
          </Table>
          <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
            <span>{result.meta.total} {adminsOnly ? 'admin(s)' : 'user(s)'}</span>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button variant="secondary" disabled={page * result.meta.limit >= result.meta.total} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        </>
      )}
      {blocking && (
        <BlockIpModal
          initialUsers={[...selected.values()]}
          onClose={() => setBlocking(false)}
          onDone={() => {
            setBlocking(false);
            setSelected(new Map());
            setTick((t) => t + 1);
          }}
        />
      )}
      {inviting && (
        <InviteModal
          asAdmin={adminsOnly}
          apps={apps ?? []}
          onClose={() => setParams({})}
          onDone={() => {
            setParams({});
            setTick((t) => t + 1);
          }}
          call={call}
        />
      )}
    </>
  );
}

function InviteModal({ asAdmin, apps, onClose, onDone, call }: { asAdmin: boolean; apps: Application[]; onClose: () => void; onDone: () => void; call: ReturnType<typeof useAuth>['call'] }) {
  const { isSuperAdmin } = useAuth();
  const [f, setF] = useState({ email: '', name: '', consoleRole: asAdmin ? 'admin' : '' });
  const [picked, setPicked] = useState<Record<string, string>>({}); // clientId → role
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const usable = apps.filter((a) => a.status !== 'retired');

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await call('/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          email: f.email,
          name: f.name,
          consoleRole: f.consoleRole || null,
          apps: Object.entries(picked).map(([clientId, role]) => ({ clientId, roles: role ? [role] : [] })),
        }),
      });
      onDone();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }
  return (
    <Modal title={asAdmin ? 'Add an admin' : 'Invite a user'} onClose={onClose} wide>
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Field label="Email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </div>
        {isSuperAdmin && <Select label="SampGuard admin role" value={f.consoleRole} onChange={(v) => setF({ ...f, consoleRole: v })} options={ADMIN_ROLES} />}
        {!asAdmin && (
          <div>
            <div className="text-sm font-medium text-slate-700">Apps this person may open</div>
            <p className="text-xs text-slate-500">Open apps don’t need this — anyone who signs in can use them.</p>
            <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
              {usable.map((a) => (
                <div key={a.clientId} className="flex items-center gap-3 rounded-lg px-3 py-2 ring-1 ring-slate-200">
                  <input
                    type="checkbox"
                    className="accent-brand-600"
                    id={`app-${a.clientId}`}
                    checked={a.clientId in picked}
                    onChange={(e) =>
                      setPicked((p) => {
                        const n = { ...p };
                        if (e.target.checked) n[a.clientId] = a.defaultRole || a.roles[0] || '';
                        else delete n[a.clientId];
                        return n;
                      })
                    }
                  />
                  <label htmlFor={`app-${a.clientId}`} className="flex-1 text-sm font-medium">
                    {a.name} <span className="text-xs font-normal text-slate-500">· {a.accessPolicy === 'open' ? 'open' : 'restricted'}</span>
                  </label>
                  {a.clientId in picked && (
                    <select aria-label={`Role in ${a.name}`} value={picked[a.clientId]} onChange={(e) => setPicked({ ...picked, [a.clientId]: e.target.value })} className="rounded-md px-2 py-1 text-xs ring-1 ring-slate-300">
                      {a.roles.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        <p className="text-xs text-slate-500">They get an email to set a password. They can also sign in with Google or Microsoft using the same email.</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={!f.email || f.name.trim().length < 2}>
            Send invitation
          </Button>
        </div>
      </div>
    </Modal>
  );
}

interface AccessRow {
  id: string;
  clientId: string;
  status: 'active' | 'requested' | 'revoked';
  roles: string[];
  source: string;
  validUntil?: string | null;
  updatedAt: string;
}
interface UserDetail {
  user: User & { phone?: string; disabledReason?: string; emailVerified: boolean; hasPassword: boolean; identities: { provider: string; subject: string; email?: string; emailVerified: boolean; linkedAt: string; lastUsedAt?: string }[] };
  access: AccessRow[];
  events: { _id: string; action: string; result: string; clientId: string | null; ip: string | null; createdAt: string }[];
}

export function UserDetailPage() {
  const { id = '' } = useParams();
  const { call, user: me, isSuperAdmin: isSuper } = useAuth();
  const [data, error, reload] = useLoad<UserDetail>(`/admin/users/${id}`);
  const [apps] = useLoad<Application[]>('/admin/applications');
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [blockKey, setBlockKey] = useState(0);
  const [adding, setAdding] = useState('');

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;
  const u = data.user;
  const self = me.profile.sub === u.id;
  const appOf = (clientId: string) => apps?.find((a) => a.clientId === clientId);

  async function run(fn: () => Promise<unknown>, label: string) {
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: 'success', text: label });
      reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errMsg(e) });
    }
  }
  const act = (path: string, label: string, body?: unknown) => run(() => call(`/admin/users/${id}/${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) }), label);
  const setAccess = (clientId: string, status: 'active' | 'revoked', roles: string[]) =>
    run(() => call(`/admin/users/${id}/access/${clientId}`, { method: 'PUT', body: JSON.stringify({ status, roles }) }), status === 'active' ? 'Access saved.' : 'Access removed. The user is signed out.');
  const notYet = (apps ?? []).filter((a) => a.status !== 'retired' && !data.access.some((x) => x.clientId === a.clientId));

  return (
    <>
      <PageHeader
        title={u.name}
        description={`${u.email} · created ${fmtDate(u.createdAt)} · last login ${fmtDate(u.lastLoginAt)}`}
        actions={
          <>
            <Badge value={u.status} />
            {u.status === 'pending_activation' && (
              <Button variant="secondary" onClick={() => act('resend-activation', 'Activation email sent.')}>
                Resend activation
              </Button>
            )}
            {!self && u.status !== 'disabled' && (
              <Button variant="secondary" onClick={() => act('revoke-sessions', 'Signed out of all apps.')}>
                Sign out everywhere
              </Button>
            )}
            {!self && u.status !== 'disabled' && (
              <Button
                variant="danger"
                onClick={() => {
                  const reason = window.prompt('Reason for disabling this account (optional):') ?? undefined;
                  if (reason !== undefined) void act('disable', 'User disabled and signed out of all apps.', { reason });
                }}
              >
                Disable
              </Button>
            )}
            {u.status === 'disabled' && <Button onClick={() => act('enable', 'User re-enabled.')}>Enable</Button>}
            {!self && (
              <Button variant="secondary" onClick={() => setBlockOpen(true)}>
                Block IP
              </Button>
            )}
          </>
        }
      />
      {msg && (
        <div className="mb-4">
          <Alert tone={msg.tone}>{msg.text}</Alert>
        </div>
      )}
      {u.disabledReason && (
        <div className="mb-4">
          <Alert>Disabled: {u.disabledReason}</Alert>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Card>
            <h2 className="font-semibold">Signs in with</h2>
            <ul className="mt-3 space-y-2 text-sm">
              <li className="flex justify-between">
                <span>Email & password</span>
                <span className="text-xs text-slate-500">{u.hasPassword ? 'set' : 'not set'}</span>
              </li>
              {u.identities.map((i) => (
                <li key={`${i.provider}:${i.subject}`} className="flex items-start justify-between gap-2">
                  <span>
                    <span className="font-medium capitalize">{i.provider}</span>
                    <span className="block text-xs text-slate-500">
                      {i.email ?? 'no email'} {i.emailVerified ? '· verified' : '· not verified'} · last used {fmtDate(i.lastUsedAt)}
                    </span>
                  </span>
                  <button
                    className="text-xs font-semibold text-rose-600 hover:underline"
                    onClick={() => {
                      if (window.confirm(`Unlink ${i.provider}? The user can no longer sign in with it.`))
                        void run(() => call(`/admin/users/${id}/identities/${encodeURIComponent(i.provider)}/${encodeURIComponent(i.subject)}`, { method: 'DELETE' }), 'Login unlinked.');
                    }}
                  >
                    Unlink
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {isSuper && !self && (
            <Card>
              <Select
                label="SampGuard admin role"
                value={u.consoleRole ?? ''}
                onChange={(v) => void run(() => call(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ consoleRole: v || null }) }), 'Admin role updated.')}
                options={ADMIN_ROLES}
              />
            </Card>
          )}
        </div>
        <Card className="lg:col-span-2">
          <h2 className="font-semibold">App access</h2>
          <p className="text-xs text-slate-500">Who may open which app, and with which role. Roles are sent to the app in the app_roles claim.</p>
          <div className="mt-3 divide-y divide-slate-100">
            {data.access.length === 0 && <p className="py-3 text-sm text-slate-500">No app access yet. Open apps are available on first sign-in.</p>}
            {data.access.map((a) => {
              const app = appOf(a.clientId);
              return (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <div className="font-medium">{app?.name ?? a.clientId}</div>
                    <div className="text-xs text-slate-500">
                      via {a.source} · {fmtDate(a.updatedAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge value={a.status === 'requested' ? 'waiting' : a.status} />
                    {app && a.status !== 'revoked' && (
                      <select
                        aria-label={`Role in ${app.name}`}
                        value={a.roles[0] ?? ''}
                        onChange={(e) => void setAccess(a.clientId, 'active', [e.target.value])}
                        className="rounded-md px-2 py-1 text-xs ring-1 ring-slate-300"
                      >
                        {!a.roles.length && <option value="">choose role</option>}
                        {app.roles.map((r) => (
                          <option key={r}>{r}</option>
                        ))}
                      </select>
                    )}
                    {a.status === 'requested' && app && (
                      <Button className="!px-3 !py-1 text-xs" onClick={() => void setAccess(a.clientId, 'active', [app.defaultRole || app.roles[0] || 'User'])}>
                        Approve
                      </Button>
                    )}
                    {a.status === 'revoked' ? (
                      <Button variant="secondary" className="!px-3 !py-1 text-xs" onClick={() => void setAccess(a.clientId, 'active', a.roles)}>
                        Restore
                      </Button>
                    ) : (
                      <Button variant="ghost" className="!px-3 !py-1 text-xs text-rose-600" onClick={() => void setAccess(a.clientId, 'revoked', a.roles)}>
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {notYet.length > 0 && (
            <div className="mt-4 flex items-end gap-2">
              <div className="flex-1">
                <Select label="Give access to another app" value={adding} onChange={setAdding} options={[{ value: '', label: 'Choose an app…' }, ...notYet.map((a) => ({ value: a.clientId, label: a.name }))]} />
              </div>
              <Button
                disabled={!adding}
                onClick={() => {
                  const app = appOf(adding);
                  void setAccess(adding, 'active', app ? [app.defaultRole || app.roles[0] || 'User'] : []).then(() => setAdding(''));
                }}
              >
                Give access
              </Button>
            </div>
          )}
        </Card>
      </div>
      <Card className="mt-6">
        <h2 className="font-semibold">Recent activity</h2>
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {data.events.length === 0 && <li className="py-3 text-slate-500">No activity yet.</li>}
          {data.events.map((e) => (
            <li key={e._id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span>
                <span className="font-medium">{e.action}</span>
                {e.clientId && <span className="text-slate-500"> · {e.clientId}</span>}
              </span>
              <span className="flex items-center gap-2 text-xs text-slate-500">
                {e.ip} · {fmtDate(e.createdAt)} <Badge value={e.result} />
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <div className="mt-6">
        <h2 className="mb-3 font-semibold">IP blocks affecting this user</h2>
        <IpBlocksTable userId={u.id} reloadKey={blockKey} />
      </div>
      {blockOpen && (
        <BlockIpModal
          initialUsers={[{ id: u.id, name: u.name, email: u.email }]}
          onClose={() => setBlockOpen(false)}
          onDone={() => {
            setBlockOpen(false);
            setBlockKey((k) => k + 1);
            setMsg({ tone: 'success', text: 'IP block added for this user.' });
          }}
        />
      )}
    </>
  );
}
