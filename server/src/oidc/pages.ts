import type { ErrorOut, KoaContextWithOIDC } from 'oidc-provider';

/** Minimal branded HTML pages rendered by oidc-provider itself (logout, errors). */
const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

const shell = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · SampGuard</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(135deg,#eef2ff,#f8fafc);font-family:system-ui,Segoe UI,Arial,sans-serif;color:#0f172a}
.card{background:#fff;max-width:420px;width:calc(100% - 32px);padding:32px;border-radius:16px;box-shadow:0 10px 40px rgba(15,23,42,.08)}
.brand{font-weight:800;font-size:20px}.brand span{color:#4f46e5}
h1{font-size:20px;margin:20px 0 8px}p{color:#475569;line-height:1.5}
button,a.btn{display:inline-block;background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:11px 18px;font-weight:600;font-size:15px;cursor:pointer;text-decoration:none}
button.secondary{background:#e2e8f0;color:#0f172a;margin-left:8px}
code{background:#f1f5f9;padding:2px 6px;border-radius:6px}
</style></head><body><main class="card"><div class="brand">Samp<span>Guard</span></div>${body}</main></body></html>`;

export async function renderLogoutPage(ctx: KoaContextWithOIDC, form: string): Promise<void> {
  ctx.body = shell(
    'Sign out',
    `<h1>Sign out of all Sampledge apps?</h1>
     <p>You will be signed out of SampGuard and every app that uses it on this browser.</p>
     ${form}
     <button form="op.logoutForm" type="submit" value="yes" name="logout">Yes, sign me out</button>
     <button form="op.logoutForm" class="secondary" type="submit">Stay signed in</button>`,
  );
}

export async function renderPostLogoutPage(ctx: KoaContextWithOIDC): Promise<void> {
  const name = ctx.oidc.client?.clientName;
  ctx.body = shell(
    'Signed out',
    `<h1>You're signed out</h1><p>${name ? `You have signed out of ${esc(name)} and SampGuard.` : 'You have signed out of SampGuard.'}</p>
     <a class="btn" href="/">Sign in again</a>`,
  );
}

export async function renderErrorPage(ctx: KoaContextWithOIDC, out: ErrorOut): Promise<void> {
  ctx.type = 'html';
  ctx.body = shell(
    'Error',
    `<h1>We couldn't complete that request</h1>
     <p>${esc(out.error_description ?? 'The sign-in request was invalid or has expired.')}</p>
     <p><code>${esc(out.error)}</code></p>
     <a class="btn" href="/">Go to SampGuard</a>`,
  );
}
