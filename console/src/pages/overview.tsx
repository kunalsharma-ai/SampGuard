import { Link } from 'react-router';
import { Alert, Spinner } from '../components/ui';
import { Card, PageHeader, useLoad } from '../components/kit';

interface Overview {
  users: { total: number; active: number; pendingActivation: number; disabled: number };
  workspaces: number;
  applications: number;
  pendingRegistrations: number;
  activeSessions: number;
  failedLogins24h: number;
  loginsByDay: { date: string; success: number; failure: number }[];
  loginsByApp: { clientId: string; logins: number }[];
}

function Kpi({ label, value, sub, to, tone }: { label: string; value: number; sub?: string; to?: string; tone?: 'warn' | 'bad' }) {
  const body = (
    <Card className={`h-full transition ${to ? 'hover:ring-brand-500' : ''}`}>
      <div className="text-sm text-slate-500">{label}</div>
      <div className={`mt-2 text-3xl font-bold tabular-nums ${tone === 'bad' ? 'text-rose-600' : tone === 'warn' ? 'text-amber-600' : ''}`}>{value.toLocaleString()}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </Card>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

/** FR-CON-01: overview dashboard. */
export function OverviewPage() {
  const [data, error] = useLoad<Overview>('/admin/overview');
  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;
  const max = Math.max(1, ...data.loginsByDay.map((d) => d.success + d.failure));
  const appMax = Math.max(1, ...data.loginsByApp.map((a) => a.logins));

  return (
    <>
      <PageHeader title="Overview" description="Every Sampledge login, account and application at a glance." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Users" value={data.users.total} sub={`${data.users.active} active · ${data.users.pendingActivation} pending · ${data.users.disabled} disabled`} to="/users" />
        <Kpi label="Workspaces (clients)" value={data.workspaces} to="/workspaces" />
        <Kpi label="Applications" value={data.applications} to="/applications" />
        <Kpi label="Sign-ups awaiting review" value={data.pendingRegistrations} to="/registrations" tone={data.pendingRegistrations ? 'warn' : undefined} />
        <Kpi label="Active sessions" value={data.activeSessions} />
        <Kpi label="Failed logins (24 h)" value={data.failedLogins24h} to="/audit?action=login.failure" tone={data.failedLogins24h > 50 ? 'bad' : undefined} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="font-semibold">Logins — last 7 days</h2>
          <div className="mt-6 flex h-48 items-end gap-3" role="img" aria-label="Successful and failed logins per day">
            {data.loginsByDay.map((d) => (
              <div key={d.date} className="flex flex-1 flex-col items-center gap-2">
                <div className="flex w-full flex-1 flex-col justify-end overflow-hidden rounded-md bg-slate-50">
                  <div className="bg-rose-400" style={{ height: `${(d.failure / max) * 100}%` }} title={`${d.failure} failed`} />
                  <div className="bg-brand-500" style={{ height: `${(d.success / max) * 100}%` }} title={`${d.success} successful`} />
                </div>
                <div className="text-xs text-slate-500">{new Date(d.date).toLocaleDateString(undefined, { weekday: 'short' })}</div>
                <div className="text-xs font-medium tabular-nums">{d.success}</div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex gap-4 text-xs text-slate-500">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-brand-500" /> Successful
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-400" /> Failed
            </span>
          </div>
        </Card>
        <Card>
          <h2 className="font-semibold">Logins by app — 7 days</h2>
          {data.loginsByApp.length === 0 && <p className="mt-4 text-sm text-slate-500">No logins yet.</p>}
          <ul className="mt-4 space-y-3">
            {data.loginsByApp.map((a) => (
              <li key={a.clientId}>
                <div className="flex justify-between text-sm">
                  <span className="font-medium">{a.clientId}</span>
                  <span className="tabular-nums text-slate-500">{a.logins}</span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-slate-100">
                  <div className="h-2 rounded-full bg-brand-500" style={{ width: `${(a.logins / appMax) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
