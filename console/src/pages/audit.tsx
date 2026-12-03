import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Alert, Button, Field, Spinner } from '../components/ui';
import { Badge, PageHeader, Select, Table, errMsg, fmtDate } from '../components/kit';
import { useAuth } from '../lib/auth';

interface Event {
  id: string;
  action: string;
  result: string;
  actorEmail: string | null;
  actorId: string | null;
  targetType: string | null;
  targetId: string | null;
  clientId: string | null;
  ip: string | null;
  createdAt: string;
}

/** FR-CON-09: audit log viewer with filters and CSV export. */
export function AuditPage() {
  const { callPaged } = useAuth();
  const [params] = useSearchParams();
  const [action, setAction] = useState(params.get('action') ?? '');
  const [actor, setActor] = useState('');
  const [result, setResult] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Awaited<ReturnType<typeof callPaged<Event>>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const qs = new URLSearchParams({ page: String(page), limit: '50' });
    if (action) qs.set('action', action);
    if (actor) qs.set('actor', actor);
    if (result) qs.set('result', result);
    let alive = true;
    callPaged<Event>(`/admin/audit?${qs}`)
      .then((r) => alive && setData(r))
      .catch((e: unknown) => alive && setError(errMsg(e)));
    return () => {
      alive = false;
    };
  }, [action, actor, result, page, callPaged]);

  function exportCsv() {
    if (!data) return;
    const rows = [['time', 'action', 'result', 'actor', 'app', 'target', 'ip']].concat(
      data.data.map((e) => [e.createdAt, e.action, e.result, e.actorEmail ?? e.actorId ?? '', e.clientId ?? '', `${e.targetType ?? ''}:${e.targetId ?? ''}`, e.ip ?? '']),
    );
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `sampguard-audit-page-${page}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <>
      <PageHeader title="Audit log" description="Every sign-in, admin action and access change. Append-only." actions={<Button variant="secondary" onClick={exportCsv} disabled={!data?.data.length}>Export CSV</Button>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Select
          label="Action"
          value={action}
          onChange={(v) => {
            setPage(1);
            setAction(v);
          }}
          options={['', 'login.success', 'login.failure', 'authorize.denied', 'registration.submitted', 'registration.approved', 'user.invited', 'user.activated', 'user.disabled', 'application.created', 'application.updated', 'application.secret_rotated', 'entitlement.granted', 'entitlement.revoked'].map((a) => ({ value: a, label: a || 'All actions' }))}
        />
        <Field
          label="Actor (email or id)"
          value={actor}
          onChange={(e) => {
            setPage(1);
            setActor(e.target.value);
          }}
        />
        <Select
          label="Result"
          value={result}
          onChange={(v) => {
            setPage(1);
            setResult(v);
          }}
          options={[
            { value: '', label: 'All' },
            { value: 'success', label: 'Success' },
            { value: 'failure', label: 'Failure' },
          ]}
        />
      </div>
      {error && <Alert>{error}</Alert>}
      {!data && !error && <Spinner />}
      {data && (
        <>
          <Table head={['Time', 'Action', 'Actor', 'App', 'Target', 'IP', 'Result']} empty={data.data.length === 0}>
            {data.data.map((e) => (
              <tr key={e.id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-500">{fmtDate(e.createdAt)}</td>
                <td className="px-4 py-2.5 font-medium">{e.action}</td>
                <td className="px-4 py-2.5 text-xs">{e.actorEmail ?? e.actorId ?? '—'}</td>
                <td className="px-4 py-2.5 text-xs">{e.clientId ?? '—'}</td>
                <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{e.targetType ? `${e.targetType}:${e.targetId?.slice(-6)}` : '—'}</td>
                <td className="px-4 py-2.5 text-xs text-slate-500">{e.ip ?? '—'}</td>
                <td className="px-4 py-2.5">
                  <Badge value={e.result} />
                </td>
              </tr>
            ))}
          </Table>
          <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
            <span>{data.meta.total.toLocaleString()} event(s)</span>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button variant="secondary" disabled={page * data.meta.limit >= data.meta.total} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
