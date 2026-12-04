import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Alert, Button, Field, Spinner } from '../components/ui';
import { Badge, Card, Modal, PageHeader, Select, Table, errMsg, fmtDate, useLoad } from '../components/kit';
import { useAuth } from '../lib/auth';
import { BlockIpModal, IpBlocksTable, type PickedUser } from './ip-blocks';

interface User {
  id: string;
  email: string;
  name: string;
  status: string;
  consoleRole: string | null;
  memberships: { workspaceId: string; role: string }[];
  lastLoginAt?: string;
  createdAt: string;
}
interface Paged<T> {
  data: T[];
  meta: { page: number; limit: number; total: number };
}

const STATUSES = ['', 'active', 'pending_activation', 'disabled', 'locked'];
const CONSOLE_ROLES = ['', 'read_only', 'support_admin', 'security_admin', 'super_admin'];

export function UsersPage() {
  const { call, callPaged } = useAuth();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Paged<User> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const inviteWs = params.get('invite');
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
    let alive = true;
    callPaged<User>(`/admin/users?${qs}`)
      .then((r) => alive && setResult(r))
      .catch((e: unknown) => alive && setError(errMsg(e)));
    return () => {
      alive = false;
    };
  }, [q, status, page, tick, callPaged]);

  return (
    <>
      <PageHeader title="Users" description="Everyone with a SampGuard account. Passwords are never visible to anyone." actions={
          <>
            {selected.size > 0 && (
              <Button variant="danger" onClick={() => setBlocking(true)}>
                Block IP for {selected.size} selected
              </Button>
            )}
            <Button onClick={() => setParams({ invite: '' })}>+ Invite user</Button>
          </>
        }
      />
      <div className="mb-4 grid max-w-2xl gap-3 sm:grid-cols-2">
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
      </div>
      {error && <Alert>{error}</Alert>}
      {!result && !error && <Spinner />}
      {result && (
        <>
          <Table head={['', 'User', 'Status', 'Console role', 'Workspaces', 'Last login', 'Created']} empty={result.data.length === 0}>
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
                <td className="px-4 py-3 text-xs">{u.consoleRole?.replace('_', ' ') ?? '—'}</td>
                <td className="px-4 py-3 tabular-nums">{u.memberships.length}</td>
                <td className="px-4 py-3 text-xs text-slate-500">{fmtDate(u.lastLoginAt)}</td>
                <td className="px-4 py-3 text-xs text-slate-500">{fmtDate(u.createdAt)}</td>
              </tr>
            ))}
          </Table>
          <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
            <span>{result.meta.total} user(s)</span>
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
      {inviteWs !== null && (
        <InviteModal
          workspaceId={inviteWs}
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

function InviteModal({ workspaceId, onClose, onDone, call }: { workspaceId: string; onClose: () => void; onDone: () => void; call: ReturnType<typeof useAuth>['call'] }) {
  const { isSuperAdmin: isSuper } = useAuth();
  const [workspaces] = useLoad<{ id: string; name: string }[]>('/admin/workspaces');
  const [f, setF] = useState({ email: '', name: '', workspaceId, workspaceRole: 'member', consoleRole: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await call('/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          email: f.email,
          name: f.name,
          workspaceId: f.workspaceId || undefined,
          workspaceRole: f.workspaceRole,
          consoleRole: f.consoleRole || null,
        }),
      });
      onDone();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }

  return (
    <Modal title="Invite user" onClose={onClose}>
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Email" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Field label="Full name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Select
          label="Workspace"
          value={f.workspaceId}
          onChange={(v) => setF({ ...f, workspaceId: v })}
          options={[{ value: '', label: 'None (internal staff)' }, ...(workspaces ?? []).map((w) => ({ value: w.id, label: w.name }))]}
        />
        {f.workspaceId && (
          <Select label="Workspace role" value={f.workspaceRole} onChange={(v) => setF({ ...f, workspaceRole: v })} options={['member', 'admin', 'owner'].map((r) => ({ value: r, label: r }))} />
        )}
        {isSuper && (
          <Select
            label="Admin console access"
            value={f.consoleRole}
            onChange={(v) => setF({ ...f, consoleRole: v })}
            options={CONSOLE_ROLES.map((r) => ({ value: r, label: r ? r.replace('_', ' ') : 'No console access' }))}
          />
        )}
        <p className="text-xs text-slate-500">The user receives an activation link (valid 72 hours) to set their own password. No password is ever emailed.</p>
        <div className="flex justify-end">
          <Button onClick={submit} loading={busy} disabled={!f.email || f.name.trim().length < 2}>
            Send invitation
          </Button>
        </div>
      </div>
    </Modal>
  );
}

interface UserDetail {
  user: User & { phone?: string; disabledReason?: string; emailVerified: boolean };
  workspaces: { _id: string; name: string; slug: string; status: string }[];
  entitlements: { _id: string; clientId: string; roles: string[]; userId: string | null }[];
  events: { _id: string; action: string; result: string; clientId: string | null; ip: string | null; createdAt: string }[];
}

export function UserDetailPage() {
  const { id = '' } = useParams();
  const { call, user: me, isSuperAdmin: isSuper } = useAuth();
  const [data, error, reload] = useLoad<UserDetail>(`/admin/users/${id}`);
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [blockKey, setBlockKey] = useState(0);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;
  const u = data.user;
  const self = me.profile.sub === u.id;

  async function act(path: string, label: string, body?: unknown) {
    setMsg(null);
    try {
      await call(`/admin/users/${id}/${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) });
      setMsg({ tone: 'success', text: label });
      reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errMsg(e) });
    }
  }
  async function setRole(consoleRole: string) {
    try {
      await call(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ consoleRole: consoleRole || null }) });
      setMsg({ tone: 'success', text: 'Console role updated.' });
      reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errMsg(e) });
    }
  }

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
        <Card>
          <h2 className="font-semibold">Workspaces</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {data.workspaces.length === 0 && <li className="text-slate-500">None</li>}
            {data.workspaces.map((w) => (
              <li key={w._id}>
                <Link to={`/workspaces/${w._id}`} className="font-medium text-brand-700 hover:underline">
                  {w.name}
                </Link>{' '}
                <span className="text-xs text-slate-500">({u.memberships.find((m) => String(m.workspaceId) === w._id)?.role})</span>
              </li>
            ))}
          </ul>
          <h2 className="mt-6 font-semibold">App access</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {data.entitlements.length === 0 && <li className="text-slate-500">None</li>}
            {data.entitlements.map((e) => (
              <li key={e._id}>
                <span className="font-medium">{e.clientId}</span> <span className="text-xs text-slate-500">— {e.roles.join(', ')}</span>
              </li>
            ))}
          </ul>
          {isSuper && !self && (
            <div className="mt-6">
              <Select
                label="Admin console role"
                value={u.consoleRole ?? ''}
                onChange={setRole}
                options={CONSOLE_ROLES.map((r) => ({ value: r, label: r ? r.replace('_', ' ') : 'No console access' }))}
              />
            </div>
          )}
        </Card>
        <Card className="lg:col-span-2">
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
      </div>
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
