import { ApiError } from './api';

/**
 * Turns a failure while starting sign-in into a message a person can act on.
 * Without this, the page waited forever on a spinner and the sign-in screen never appeared.
 */
export function startErrorMessage(e: unknown): { title: string; message: string; detail?: string } {
  // oidc-client-ts needs Web Crypto (PKCE), which browsers only allow on HTTPS or localhost.
  if (!window.isSecureContext || !window.crypto?.subtle) {
    return {
      title: 'Open this page over HTTPS',
      message: `Sign-in only works on a secure address. Open https://${window.location.host}${window.location.pathname} instead of http://.`,
    };
  }
  if (e instanceof ApiError) {
    if (e.status >= 500 || e.status === 0) {
      return { title: 'Sign-in service is not responding', message: 'Please try again in a minute. If this keeps happening, tell your administrator.', detail: `HTTP ${e.status} from /api/v1/public-config` };
    }
    return { title: 'Sign-in could not start', message: e.message, detail: `HTTP ${e.status} ${e.code}` };
  }
  if (e instanceof TypeError) {
    return { title: 'Sign-in service is not reachable', message: 'Check your connection and try again.', detail: e.message };
  }
  return { title: 'Sign-in could not start', message: 'Please try again.', detail: e instanceof Error ? e.message : String(e) };
}
