import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Link, NavLink, Outlet, RouterProvider, useNavigate } from 'react-router';
import './index.css';
import { AuthProvider, useAuth, userManager } from './lib/auth';
import { Alert, AuthLayout, Logo, Spinner } from './components/ui';
import { OverviewPage } from './pages/overview';
import { RegistrationsPage } from './pages/registrations';
import { ApplicationDetailPage, ApplicationsPage } from './pages/applications';
import { WorkspaceDetailPage, WorkspacesPage } from './pages/workspaces';
import { UserDetailPage, UsersPage } from './pages/users';
import { AuditPage } from './pages/audit';
import { IpBlocksPage } from './pages/ip-blocks';

const NAV = [
  { to: '/', label: 'Overview', end: true },
  { to: '/registrations', label: 'Sign-ups' },
  { to: '/applications', label: 'Applications' },
  { to: '/workspaces', label: 'Workspaces' },
  { to: '/users', label: 'Users' },
  { to: '/ip-blocks', label: 'IP blocking' },
  { to: '/audit', label: 'Audit log' },
];

function Shell() {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const roles = (user.profile as { app_roles?: string[] }).app_roles ?? [];
  return (
    <div className="min-h-screen lg:flex">
      <aside className={`${open ? 'block' : 'hidden'} border-b border-slate-200 bg-white lg:sticky lg:top-0 lg:block lg:h-screen lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-r`}>
        <div className="hidden px-5 py-5 lg:block">
          <Logo small />
          <div className="mt-1 text-xs font-medium text-slate-500">Admin Console</div>
        </div>
        <nav className="space-y-1 px-3 py-3" aria-label="Main">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              onClick={() => setOpen(false)}
              className={({ isActive }) => `block rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-700 hover:bg-slate-100'}`}
            >
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-100 px-5 py-4 text-xs text-slate-500 lg:absolute lg:bottom-0 lg:w-64">
          <div className="truncate font-medium text-slate-800">{user.profile.name ?? user.profile.email}</div>
          <div className="truncate">{user.profile.email}</div>
          <div className="mt-1">{roles.join(', ').replace(/_/g, ' ')}</div>
          <div className="mt-3 flex gap-3">
            <a href="/" className="font-semibold text-brand-600 hover:underline">
              My workspace
            </a>
            <button onClick={() => void signOut()} className="font-semibold text-slate-600 hover:text-slate-900">
              Sign out
            </button>
          </div>
        </div>
      </aside>
      <div className="flex-1">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <Logo small />
          <button onClick={() => setOpen((o) => !o)} className="rounded-lg px-3 py-2 text-sm font-medium ring-1 ring-slate-200" aria-expanded={open}>
            Menu
          </button>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function Protected() {
  return (
    <AuthProvider fallback={<Spinner label="Signing you in…" />}>
      <Shell />
    </AuthProvider>
  );
}

function CallbackPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    userManager()
      .then((um) => um.signinRedirectCallback())
      .then((u) => navigate((u.state as { returnTo?: string } | undefined)?.returnTo ?? '/', { replace: true }))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Sign-in failed.'));
  }, [navigate]);
  if (error)
    return (
      <AuthLayout title="Sign-in failed" subtitle="Only SampGuard administrators can open the Admin Console.">
        <Alert>{error}</Alert>
        <div className="mt-6 flex gap-4 text-sm font-semibold">
          <Link to="/" className="text-brand-600">
            Try again
          </Link>
          <a href="/" className="text-slate-600">
            Go to my workspace
          </a>
        </div>
      </AuthLayout>
    );
  return <Spinner label="Signing you in…" />;
}

function NotFound() {
  return (
    <div className="py-20 text-center">
      <h1 className="text-2xl font-bold">Page not found</h1>
      <Link to="/" className="mt-4 inline-block text-sm font-semibold text-brand-600">
        Back to overview
      </Link>
    </div>
  );
}

const router = createBrowserRouter(
  [
    { path: '/callback', element: <CallbackPage /> },
    {
      element: <Protected />,
      children: [
        { path: '/', element: <OverviewPage /> },
        { path: '/registrations', element: <RegistrationsPage /> },
        { path: '/applications', element: <ApplicationsPage /> },
        { path: '/applications/:id', element: <ApplicationDetailPage /> },
        { path: '/workspaces', element: <WorkspacesPage /> },
        { path: '/workspaces/:id', element: <WorkspaceDetailPage /> },
        { path: '/users', element: <UsersPage /> },
        { path: '/users/:id', element: <UserDetailPage /> },
        { path: '/ip-blocks', element: <IpBlocksPage /> },
        { path: '/audit', element: <AuditPage /> },
        { path: '*', element: <NotFound /> },
      ],
    },
  ],
  { basename: '/admin' },
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
