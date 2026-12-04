import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, Field, Spinner } from '../components/ui';
import { Badge, Modal, PageHeader, Select, Table, errMsg, fmtDate, useLoad } from '../components/kit';
import { useAuth } from '../lib/auth';
import { ApiError } from '../lib/api';

export interface PickedUser {
  id: string;
  name: string;
  email: string;
}
interface Rule {
  id: string;
  entries: string[];
  scope: 'all' | 'users';
  users: PickedUser[];
  reason: string;
  status: 'active' | 'expired' | 'removed';
  expiresAt: string | null;
  hits: number;
  lastHitAt: string | null;
  createdAt: string;
}
interface RecentIp {
  ip: string;
  lastSeen: string;
  count: number;
}

const DURATIONS = [
  { value: '', label: 'Permanent (until lifted)' },
  { value: '1', label: '1 hour' },
  { value: '24', label: '24 hours' },
  { value: '168', label: '7 days' },
  { value: '720', label: '30 days' },
  { value: '2160', label: '90 days' },
];

// Quick client-side shape check for live feedback; the server validates authoritatively.
const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}(\/(3[0-2]|[12]?\d))?$/;
const IPV6 = /^[0-9a-f:]+:[0-9a-f:.]*(\/(12[0-8]|1[01]\d|[1-9]?\d))?$/i;
export const looksLikeIp = (s: string) => IPV4.test(s) || IPV6.test(s);
const splitEntries = (s: string) =>
  [...new Set(s.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))];

/** Create a block for everyone, one user, or many users (FR-SEC-07/08). */
export function BlockIpModal({ initialUsers = [], onClose, onDone }: { initialUsers?: PickedUser[]; onClose: () => void; onDone: () => void }) {
  const { call } = useAuth();
  const [scope, setScope] = useState<'all' | 'users'>(initialUsers.length ? 'users' : 'all');
  const [users, setUsers] = useState<PickedUser[]>(initialUsers);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PickedUser[]>([]);
  const [ips, setIps] = useState('');
  const [duration, setDuration] = useState('');
  const [reason, setReason] = useState('');
  const [revoke, setRevoke] = useState(true);
  const [recent, setRecent] = useState<RecentIp[]>([]);
  const [selfIp, setSelfIp] = useState<string | null>(null);
  const [confirmSelf, setConfirmSelf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const entries = useMemo(() => splitEntries(ips), [ips]);
  const invalid = entries.filter((e) => !looksLikeIp(e));

  useEffect(() => {
    if (scope !== 'users' || q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => {
      call<PickedUser[]>(`/admin/users?limit=8&q=${encodeURIComponent(q.trim())}`)
        .then((r) => setFound(r.map((u) => ({ id: u.id, name: u.name, email: u.email }))))
        .catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, scope, call]);

  useEffect(() => {
    if (scope !== 'users' || users.length === 0) return setRecent([]);
    call<RecentIp[]>(`/admin/ip-blocks/recent-ips?userIds=${users.slice(0, 50).map((u) => u.id).join(',')}`)
      .then(setRecent)
      .catch(() => setRecent([]));
  }, [users, scope, call]);

  const addUser = (u: PickedUser) => {
    setUsers((x) => (x.some((y) => y.id === u.id) ? x : [...x, u]));
    setQ('');
    setFound([]);
  };
  const addIp = (ip: string) => setIps((s) => (splitEntries(s).includes(ip) ? s : `${s.trim()}${s.trim() ? '\n' : ''}${ip}`));

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await call('/admin/ip-blocks', {
        method: 'POST',
        body: JSON.stringify({
          entries,
          scope,
          userIds: scope === 'users' ? users.map((u) => u.id) : [],
          reason,
          durationHours: duration ? Number(duration) : null,
          revokeSessions: scope === 'users' && revoke,
          confirmSelfBlock: confirmSelf,
        }),
      });
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SELF_BLOCK') setSelfIp((e.details as { ip?: string } | undefined)?.ip ?? 'your IP');
      setError(errMsg(e));
      setBusy(false);
    }
  }

  const canSubmit = entries.length > 0 && invalid.length === 0 && (scope === 'all' || users.length > 0) && (!selfIp || confirmSelf);

  return (
    <Modal title="Block IP address" onClose={onClose} wide>
      <div className="space-y-5">
        {error && <Alert>{error}</Alert>}

        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Who should be blocked from these IPs?</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {(
              [
                ['all', 'Everyone', 'Nobody can sign in or open SampGuard from these IPs.'],
                ['users', 'Specific users', 'Only the selected user(s) are blocked from these IPs.'],
              ] as const
            ).map(([v, label, help]) => (
              <label key={v} className={`flex cursor-pointer gap-3 rounded-xl p-3 ring-1 ${scope === v ? 'bg-brand-50 ring-brand-500' : 'ring-slate-200 hover:bg-slate-50'}`}>
                <input type="radio" name="scope" className="mt-1 accent-brand-600" checked={scope === v} onChange={() => setScope(v)} />
                <span>
                  <span className="block text-sm font-semibold">{label}</span>
                  <span className="block text-xs text-slate-500">{help}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {scope === 'users' && (
          <div>
            <Field label={`Users (${users.length} selected)`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or email to add…" />
            {found.length > 0 && (
              <ul className="mt-1 max-h-48 overflow-auto rounded-lg bg-white shadow-lg ring-1 ring-slate-200">
                {found.map((u) => (
                  <li key={u.id}>
                    <button type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => addUser(u)}>
                      <span className="font-medium">{u.name}</span> <span className="text-slate-500">{u.email}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {users.map((u) => (
                <span key={u.id} className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 py-1 pl-3 pr-1 text-xs font-medium text-brand-700 ring-1 ring-brand-100">
                  {u.name}
                  <button type="button" aria-label={`Remove ${u.name}`} className="rounded-full px-1.5 hover:bg-brand-100" onClick={() => setUsers((x) => x.filter((y) => y.id !== u.id))}>
                    ✕
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <div>
          <label htmlFor="ips" className="block text-sm font-medium text-slate-700">
            IP addresses or ranges <span className="text-rose-600">*</span>
          </label>
          <textarea
            id="ips"
            rows={3}
            value={ips}
            onChange={(e) => setIps(e.target.value)}
            placeholder={'203.0.113.7\n198.51.100.0/24\n2001:db8::/48'}
            className="mt-1.5 block w-full rounded-lg border-0 px-3 py-2.5 font-mono text-xs ring-1 ring-slate-300 focus:ring-2 focus:ring-brand-600"
          />
          <p className="mt-1 text-xs text-slate-500">One per line (or comma separated). Single IPs or CIDR ranges, IPv4 and IPv6. Maximum 200.</p>
          {entries.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {entries.map((e) => (
                <span key={e} className={`rounded-md px-2 py-0.5 font-mono text-xs ring-1 ${looksLikeIp(e) ? 'bg-slate-50 text-slate-700 ring-slate-200' : 'bg-rose-50 text-rose-700 ring-rose-200'}`}>
                  {e}
                </span>
              ))}
            </div>
          )}
          {invalid.length > 0 && <p className="mt-1 text-xs text-rose-600">Not valid: {invalid.join(', ')}</p>}
          {recent.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-medium text-slate-600">Recent sign-in IPs of the selected users — click to add:</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {recent.map((r) => (
                  <button
                    type="button"
                    key={r.ip}
                    onClick={() => addIp(r.ip)}
                    className="rounded-md bg-white px-2 py-1 font-mono text-xs ring-1 ring-slate-200 hover:bg-brand-50 hover:ring-brand-500"
                    title={`${r.count} attempt(s), last ${fmtDate(r.lastSeen)}`}
                  >
                    + {r.ip}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Duration" value={duration} onChange={setDuration} options={DURATIONS} />
          <Field label="Reason (shown in audit log)" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. credential stuffing from this range" />
        </div>

        {scope === 'users' && (
          <label className="flex items-start gap-3 text-sm text-slate-700">
            <input type="checkbox" className="mt-1 accent-brand-600" checked={revoke} onChange={(e) => setRevoke(e.target.checked)} />
            <span>
              Also sign the selected users out of every app now
              <span className="block text-xs text-slate-500">Recommended when an account may be compromised. They can sign in again from an allowed network.</span>
            </span>
          </label>
        )}

        {selfIp && (
          <label className="flex items-start gap-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
            <input type="checkbox" className="mt-1 accent-amber-600" checked={confirmSelf} onChange={(e) => setConfirmSelf(e.target.checked)} />
            <span>
              I understand this blocks <strong>my own IP ({selfIp})</strong> and I may lose access to the console.
            </span>
          </label>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={submit} loading={busy} disabled={!canSubmit}>
            Block {entries.length || ''} IP{entries.length === 1 ? '' : 's'}
            {scope === 'users' ? ` for ${users.length} user${users.length === 1 ? '' : 's'}` : ' for everyone'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** List of blocks (optionally only those affecting one user). */
export function IpBlocksTable({ userId, reloadKey = 0 }: { userId?: string; reloadKey?: number }) {
  const { call } = useAuth();
  const [status, setStatus] = useState<'active' | 'expired' | 'removed'>('active');
  const [rules, error, reload] = useLoad<Rule[]>(`/admin/ip-blocks?status=${status}${userId ? `&userId=${userId}` : ''}&k=${reloadKey}`);
  const [msg, setMsg] = useState<string | null>(null);

  async function lift(r: Rule) {
    if (!window.confirm(`Lift the block on ${r.entries.join(', ')}?`)) return;
    try {
      await call(`/admin/ip-blocks/${r.id}`, { method: 'DELETE' });
      setMsg('Block lifted. It applies within 15 seconds on every server.');
      reload();
    } catch (e) {
      setMsg(errMsg(e));
    }
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2" role="tablist">
        {(['active', 'expired', 'removed'] as const).map((s) => (
          <button
            key={s}
            role="tab"
            aria-selected={status === s}
            onClick={() => setStatus(s)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium capitalize ${status === s ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'}`}
          >
            {s === 'removed' ? 'Lifted' : s}
          </button>
        ))}
      </div>
      {msg && (
        <div className="mb-3">
          <Alert tone="info">{msg}</Alert>
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      {!rules && !error && <Spinner />}
      {rules && (
        <Table head={['IPs / ranges', 'Applies to', 'Reason', 'Expires', 'Blocked attempts', 'Created', '']} empty={rules.length === 0}>
          {rules.map((r) => (
            <tr key={r.id} className="align-top hover:bg-slate-50">
              <td className="px-4 py-3">
                <div className="flex max-w-xs flex-wrap gap-1">
                  {r.entries.map((e) => (
                    <code key={e} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
                      {e}
                    </code>
                  ))}
                </div>
              </td>
              <td className="px-4 py-3 text-xs">
                {r.scope === 'all' ? (
                  <Badge value="everyone" />
                ) : (
                  <div className="space-y-0.5">
                    {r.users.slice(0, 4).map((u) => (
                      <div key={u.id}>
                        <Link to={`/users/${u.id}`} className="font-medium text-brand-700 hover:underline">
                          {u.name}
                        </Link>
                      </div>
                    ))}
                    {r.users.length > 4 && <div className="text-slate-500">+{r.users.length - 4} more</div>}
                  </div>
                )}
              </td>
              <td className="max-w-xs px-4 py-3 text-xs text-slate-600">{r.reason || '—'}</td>
              <td className="px-4 py-3 text-xs">{r.expiresAt ? fmtDate(r.expiresAt) : 'Never'}</td>
              <td className="px-4 py-3 text-xs tabular-nums">
                {r.hits}
                {r.lastHitAt && <div className="text-slate-500">last {fmtDate(r.lastHitAt)}</div>}
              </td>
              <td className="px-4 py-3 text-xs text-slate-500">{fmtDate(r.createdAt)}</td>
              <td className="px-4 py-3 text-right">
                {r.status === 'active' && (
                  <Button variant="secondary" onClick={() => lift(r)}>
                    Lift
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

export function IpBlocksPage() {
  const [open, setOpen] = useState(false);
  const [k, setK] = useState(0);
  return (
    <>
      <PageHeader
        title="IP blocking"
        description="Block IP addresses or ranges for everyone, for one user, or for a group of users. Blocks apply to sign-in and SampGuard pages within 15 seconds."
        actions={<Button onClick={() => setOpen(true)}>+ Block IP</Button>}
      />
      <IpBlocksTable reloadKey={k} />
      {open && (
        <BlockIpModal
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            setK((x) => x + 1);
          }}
        />
      )}
    </>
  );
}
