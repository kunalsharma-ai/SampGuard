/** Same-origin JSON client for /api/v1 (gateway routes it to the server). */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (init.token) headers.set('Authorization', `Bearer ${init.token}`);
  const res = await fetch(`/api/v1${path}`, { ...init, headers, credentials: 'same-origin' });
  const body = (await res.json().catch(() => ({}))) as { data?: T; error?: { code: string; message: string; details?: unknown } };
  if (!res.ok) {
    throw new ApiError(res.status, body.error?.code ?? 'ERROR', body.error?.message ?? 'Something went wrong. Please try again.', body.error?.details);
  }
  return body.data as T;
}

export const post = <T>(path: string, data: unknown, token?: string) =>
  api<T>(path, { method: 'POST', body: JSON.stringify(data), token });

export interface PublicConfig {
  issuer: string;
  publicUrl: string;
  consoleClientId: string;
  workspaceClientId: string;
  scope: string;
  registrationEnabled: boolean;
}

let cfg: Promise<PublicConfig> | undefined;
export const publicConfig = () =>
  (cfg ??= api<PublicConfig>('/public-config').catch((e: unknown) => {
    cfg = undefined; // do not cache a failure: "Try again" must really try again
    throw e;
  }));
