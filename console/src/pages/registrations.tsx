import { useState } from 'react';
import { Alert, Button, Field, Spinner } from '../components/ui';
import { Badge, Modal, PageHeader, Table, TextArea, errMsg, fmtDate, useLoad } from '../components/kit';
import { useAuth } from '../lib/auth';

interface Registration {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  company: string;
  country: string;
  industry?: string;
  companySize?: string;
  appsOfInterest: string[];
  message?: string;
  status: string;
  createdAt: string;
  reviewNote?: string;
}
interface App {
  clientId: string;
  name: string;
  roles: string[];
  status: string;
}

const TABS = [
  { key: 'verified', label: 'Ready for review' },
  { key: 'new', label: 'Email not confirmed' },
  { key: 'needs_info', label: 'Needs info' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
];

/** FR-REG-05: approval queue. */
export function RegistrationsPage() {
  const [tab, setTab] = useState('verified');
  const [items, error, reload] = useLoad<Registration[]>(`/admin/registrations?status=${tab}`);
  const [selected, setSelected] = useState<Registration | null>(null);

  return (
    <>
      <PageHeader title="Sign-ups" description="Requests from the website. Approving creates the workspace, the owner account and app access, and emails an activation link." />
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${tab === t.key ? 'bg-brand-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {error && <Alert>{error}</Alert>}
      {!items && !error && <Spinner />}
      {items && (
        <Table head={['Name', 'Company', 'Country', 'Apps of interest', 'Received', 'Status', '']} empty={items.length === 0}>
          {items.map((r) => (
            <tr key={r.id} className="hover:bg-slate-50">
              <td className="px-4 py-3">
                <div className="font-medium">{r.fullName}</div>
                <div className="text-xs text-slate-500">{r.email}</div>
              </td>
              <td className="px-4 py-3">{r.company}</td>
              <td className="px-4 py-3">{r.country}</td>
              <td className="px-4 py-3 text-xs">{r.appsOfInterest.join(', ') || '—'}</td>
              <td className="px-4 py-3 text-xs text-slate-500">{fmtDate(r.createdAt)}</td>
              <td className="px-4 py-3">
                <Badge value={r.status} />
              </td>
              <td className="px-4 py-3 text-right">
                <Button variant="secondary" onClick={() => setSelected(r)}>
                  {['verified', 'new', 'needs_info'].includes(r.status) ? 'Review' : 'View'}
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      {selected && (
        <ReviewModal
          reg={selected}
          onClose={() => setSelected(null)}
          onDone={() => {
            setSelected(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function ReviewModal({ reg, onClose, onDone }: { reg: Registration; onClose: () => void; onDone: () => void }) {
  const { call } = useAuth();
  const [apps] = useLoad<App[]>('/admin/applications');
  const [workspaceName, setWorkspaceName] = useState(reg.company);
  const [chosen, setChosen] = useState<Record<string, string[]>>(() => Object.fromEntries(reg.appsOfInterest.map((a) => [a, []])));
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState<'approve' | 'reject'>('approve');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = ['verified', 'new', 'needs_info'].includes(reg.status);

  const toggleApp = (app: App, on: boolean) =>
    setChosen((c) => {
      const n = { ...c };
      if (on) n[app.clientId] = [app.roles[0] ?? 'User'];
      else delete n[app.clientId];
      return n;
    });

  async function approve() {
    setBusy(true);
    setError(null);
    try {
      const list = Object.entries(chosen)
        .filter(([, roles]) => roles.length > 0)
        .map(([clientId, roles]) => ({ clientId, roles }));
      await call('/admin/registrations/' + reg.id + '/approve', { method: 'POST', body: JSON.stringify({ workspaceName, apps: list }) });
      onDone();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }

  async function reject(status: 'rejected' | 'needs_info') {
    setBusy(true);
    setError(null);
    try {
      await call('/admin/registrations/' + reg.id + '/reject', { method: 'POST', body: JSON.stringify({ reason, status }) });
      onDone();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }

  return (
    <Modal title={`${reg.fullName} · ${reg.company}`} onClose={onClose} wide>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
        {(
          [
            ['Email', reg.email],
            ['Phone', reg.phone],
            ['Country', reg.country],
            ['Industry', reg.industry],
            ['Company size', reg.companySize],
            ['Received', fmtDate(reg.createdAt)],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-slate-500">{k}</dt>
            <dd className="font-medium">{v || '—'}</dd>
          </div>
        ))}
      </dl>
      {reg.message && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{reg.message}</p>}
      {reg.status === 'new' && (
        <div className="mt-4">
          <Alert tone="info">The applicant has not confirmed their email yet. You can still approve if you have verified them another way.</Alert>
        </div>
      )}
      {reg.reviewNote && <p className="mt-4 text-sm text-slate-600">Review note: {reg.reviewNote}</p>}

      {open && (
        <div className="mt-6 border-t border-slate-100 pt-5">
          <div className="mb-4 flex gap-2">
            <Button variant={mode === 'approve' ? 'primary' : 'secondary'} onClick={() => setMode('approve')}>
              Approve
            </Button>
            <Button variant={mode === 'reject' ? 'danger' : 'secondary'} onClick={() => setMode('reject')}>
              Reject / ask for info
            </Button>
          </div>
          {error && (
            <div className="mb-4">
              <Alert>{error}</Alert>
            </div>
          )}
          {mode === 'approve' ? (
            <div className="space-y-4">
              <Field label="Workspace (company) name" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} required />
              <fieldset>
                <legend className="text-sm font-medium text-slate-700">Give access to</legend>
                {!apps && <p className="text-sm text-slate-500">Loading apps…</p>}
                <div className="mt-2 space-y-2">
                  {apps
                    ?.filter((a) => a.status !== 'retired')
                    .map((a) => {
                      const on = a.clientId in chosen;
                      return (
                        <div key={a.clientId} className={`flex flex-wrap items-center gap-3 rounded-lg p-3 ring-1 ${on ? 'bg-brand-50 ring-brand-500' : 'ring-slate-200'}`}>
                          <label className="flex flex-1 items-center gap-2 text-sm font-medium">
                            <input type="checkbox" className="accent-brand-600" checked={on} onChange={(e) => toggleApp(a, e.target.checked)} />
                            {a.name}
                            {reg.appsOfInterest.includes(a.clientId) && <span className="text-xs font-normal text-brand-700">requested</span>}
                          </label>
                          {on && (
                            <select
                              aria-label={`Role in ${a.name}`}
                              value={chosen[a.clientId]?.[0] ?? ''}
                              onChange={(e) => setChosen((c) => ({ ...c, [a.clientId]: [e.target.value] }))}
                              className="rounded-md border-0 py-1.5 text-sm ring-1 ring-slate-300"
                            >
                              {a.roles.map((r) => (
                                <option key={r}>{r}</option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    })}
                </div>
                <p className="mt-2 text-xs text-slate-500">Access applies to every member of the new workspace. The applicant becomes the workspace owner.</p>
              </fieldset>
              <div className="flex justify-end">
                <Button onClick={approve} loading={busy} disabled={!workspaceName.trim()}>
                  Approve and send activation email
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <TextArea label="Message to the applicant" value={reason} onChange={setReason} hint="This text is emailed to the applicant." />
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => reject('needs_info')} loading={busy} disabled={reason.trim().length < 2}>
                  Ask for more info
                </Button>
                <Button variant="danger" onClick={() => reject('rejected')} loading={busy} disabled={reason.trim().length < 2}>
                  Reject
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
