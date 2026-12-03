import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Alert, Button, Field, Spinner } from '../components/ui';
import { Badge, Card, Modal, PageHeader, Select, Table, errMsg, fmtDate, useLoad } from '../components/kit';
import { useAuth } from '../lib/auth';
import type { Application } from './applications';

interface Workspace {
  id: string;
  name: string;
  slug: string;
  country?: string;
  plan: string;
  status: string;
  members?: number;
  apps?: string[];
  createdAt?: string;
}
interface Detail {
  workspace: Workspace & { _id?: string };
  members: { id: string; email: string; name: string; status: string; role: string; lastLoginAt?: string }[];
  entitlements: { id: string; clientId: string; userId: string | null; roles: string[]; status: string; source: string; createdAt: string }[];
}

export function WorkspacesPage() {
  const { call } = useAuth();
  const [items, error, reload] = useLoad<Workspace[]>('/admin/workspaces');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');

  async function create() {
    try {
      await call('/admin/workspaces', { method: 'POST', body: JSON.stringify({ name, country: country || undefined }) });
      setCreating(false);
      setName('');
      setCountry('');
      reload();
    } catch (e) {
      setErr(errMsg(e));
    }
  }
  const filtered = items?.filter((w) => !q || w.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <PageHeader title="Workspaces" description="Client companies. Each workspace has members and access to specific apps." actions={<Button onClick={() => setCreating(true)}>+ New workspace</Button>} />
      <div className="mb-4 max-w-sm">
        <Field label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Company name" />
      </div>
      {error && <Alert>{error}</Alert>}
      {!items && !error && <Spinner />}
      {filtered && (
        <Table head={['Workspace', 'Country', 'Plan', 'Members', 'Apps', 'Status']} empty={filtered.length === 0}>
          {filtered.map((w) => (
            <tr key={w.id} className="hover:bg-slate-50">
              <td className="px-4 py-3">
                <Link to={`/workspaces/${w.id}`} className="font-medium text-brand-700 hover:underline">
                  {w.name}
                </Link>
                <div className="font-mono text-xs text-slate-500">{w.slug}</div>
              </td>
              <td className="px-4 py-3">{w.country || '—'}</td>
              <td className="px-4 py-3">{w.plan}</td>
              <td className="px-4 py-3 tabular-nums">{w.members ?? 0}</td>
              <td className="px-4 py-3 text-xs">{w.apps?.join(', ') || '—'}</td>
              <td className="px-4 py-3">
                <Badge value={w.status} />
              </td>
            </tr>
          ))}
        </Table>
      )}
      {creating && (
        <Modal title="New workspace" onClose={() => setCreating(false)}>
          <div className="space-y-4">
            {err && <Alert>{err}</Alert>}
            <Field label="Company name" required value={name} onChange={(e) => setName(e.target.value)} />
            <Field label="Country" value={country} onChange={(e) => setCountry(e.target.value)} />
            <div className="flex justify-end">
              <Button onClick={create} disabled={name.trim().length < 2}>
                Create
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

export function WorkspaceDetailPage() {
  const { id = '' } = useParams();
  const { call } = useAuth();
  const [data, error, reload] = useLoad<Detail>(`/admin/workspaces/${id}`);
  const [apps] = useLoad<Application[]>('/admin/applications');
  const [granting, setGranting] = useState(false);
  const [grant, setGrant] = useState({ clientId: '', role: '', userId: '' });
  const [msg, setMsg] = useState<string | null>(null);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;
  const ws = data.workspace;
  const selectedApp = apps?.find((a) => a.clientId === grant.clientId);
  const appName = (cid: string) => apps?.find((a) => a.clientId === cid)?.name ?? cid;

  async function doGrant() {
    setMsg(null);
    try {
      await call(`/admin/workspaces/${id}/entitlements`, {
        method: 'POST',
        body: JSON.stringify({ clientId: grant.clientId, roles: [grant.role], userId: grant.userId || null }),
      });
      setGranting(false);
      reload();
    } catch (e) {
      setMsg(errMsg(e));
    }
  }
  async function revoke(entId: string) {
    if (!window.confirm('Revoke this access? Users lose access at their next token refresh (within 10 minutes).')) return;
    try {
      await call(`/admin/workspaces/${id}/entitlements/${entId}`, { method: 'DELETE' });
      reload();
    } catch (e) {
      setMsg(errMsg(e));
    }
  }
  async function setStatus(status: string) {
    try {
      await call(`/admin/workspaces/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      reload();
    } catch (e) {
      setMsg(errMsg(e));
    }
  }

  return (
    <>
      <PageHeader
        title={ws.name}
        description={`${ws.country ?? ''} · plan ${ws.plan} · created ${fmtDate(ws.createdAt)}`}
        actions={
          <>
            <Badge value={ws.status} />
            <Button variant="secondary" onClick={() => setStatus(ws.status === 'active' ? 'suspended' : 'active')}>
              {ws.status === 'active' ? 'Suspend' : 'Re-activate'}
            </Button>
            <Link to="/workspaces" className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100">
              ← All workspaces
            </Link>
          </>
        }
      />
      {msg && (
        <div className="mb-4">
          <Alert>{msg}</Alert>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">App access</h2>
            <Button onClick={() => setGranting(true)}>+ Grant access</Button>
          </div>
          <ul className="mt-4 divide-y divide-slate-100">
            {data.entitlements.length === 0 && <li className="py-4 text-sm text-slate-500">No app access yet.</li>}
            {data.entitlements.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <div className="font-medium">{appName(e.clientId)}</div>
                  <div className="text-xs text-slate-500">
                    {e.roles.join(', ')} · {e.userId ? `user ${data.members.find((m) => m.id === e.userId)?.email ?? e.userId}` : 'all members'} · {e.source}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge value={e.status} />
                  {e.status === 'active' && (
                    <Button variant="ghost" onClick={() => revoke(e.id)}>
                      Revoke
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Members</h2>
            <Link to={`/users?invite=${id}`} className="rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
              + Invite member
            </Link>
          </div>
          <ul className="mt-4 divide-y divide-slate-100">
            {data.members.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <Link to={`/users/${m.id}`} className="font-medium hover:underline">
                    {m.name}
                  </Link>
                  <div className="text-xs text-slate-500">
                    {m.email} · {m.role} · last login {fmtDate(m.lastLoginAt)}
                  </div>
                </div>
                <Badge value={m.status} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {granting && (
        <Modal title="Grant app access" onClose={() => setGranting(false)}>
          <div className="space-y-4">
            <Select
              label="Application"
              required
              value={grant.clientId}
              onChange={(v) => setGrant({ clientId: v, role: apps?.find((a) => a.clientId === v)?.roles[0] ?? '', userId: '' })}
              options={[{ value: '', label: 'Select…' }, ...(apps ?? []).filter((a) => a.status !== 'retired').map((a) => ({ value: a.clientId, label: `${a.name} (${a.status})` }))]}
            />
            {selectedApp && (
              <Select label="Role" value={grant.role} onChange={(v) => setGrant({ ...grant, role: v })} options={selectedApp.roles.map((r) => ({ value: r, label: r }))} />
            )}
            <Select
              label="Who"
              value={grant.userId}
              onChange={(v) => setGrant({ ...grant, userId: v })}
              options={[{ value: '', label: 'All members of this workspace' }, ...data.members.map((m) => ({ value: m.id, label: `${m.name} (${m.email})` }))]}
            />
            <div className="flex justify-end">
              <Button onClick={doGrant} disabled={!grant.clientId || !grant.role}>
                Grant access
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
