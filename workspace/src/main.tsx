import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Link, RouterProvider, useNavigate } from 'react-router';
import './index.css';
import { userManager } from './lib/auth';
import { AuthLayout, Alert, Spinner } from './components/ui';
import { NoAccessPage, SignInPage } from './pages/signin';
import { RegisterPage, VerifyEmailPage } from './pages/register';
import { ActivatePage } from './pages/activate';
import { HomePage } from './pages/home';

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
      <AuthLayout title="Sign-in failed">
        <Alert>{error}</Alert>
        <Link to="/" className="mt-6 inline-block text-sm font-semibold text-brand-600">
          Try again →
        </Link>
      </AuthLayout>
    );
  return <Spinner label="Signing you in…" />;
}

function SignedOutPage() {
  return (
    <AuthLayout title="You're signed out" subtitle="You have been signed out of SampGuard and your Sampledge apps on this browser.">
      <Link to="/" className="inline-flex rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
        Sign in again
      </Link>
    </AuthLayout>
  );
}

function NotFoundPage() {
  return (
    <AuthLayout title="Page not found" subtitle="The page you are looking for does not exist.">
      <Link to="/" className="text-sm font-semibold text-brand-600 hover:underline">
        Go to your workspace →
      </Link>
    </AuthLayout>
  );
}

const router = createBrowserRouter([
  { path: '/', element: <HomePage /> },
  { path: '/signin', element: <SignInPage /> },
  { path: '/no-access', element: <NoAccessPage /> },
  { path: '/register', element: <RegisterPage /> },
  { path: '/verify-email', element: <VerifyEmailPage /> },
  { path: '/activate', element: <ActivatePage /> },
  { path: '/callback', element: <CallbackPage /> },
  { path: '/signed-out', element: <SignedOutPage /> },
  { path: '*', element: <NotFoundPage /> },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
