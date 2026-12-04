/* ═══════════ APPLICATION CONNECTIONS & INTEGRATION MANAGER ═══════════
   One reusable framework: every app is a registry entry with its own credentials,
   URLs, field mapping, role mapping and environments. No hard-coded connections. */
const ISSUER = 'https://id.sampledge.com';
const EP = { discovery: ISSUER + '/.well-known/openid-configuration', auth: ISSUER + '/auth', token: ISSUER + '/token', userinfo: ISSUER + '/me', jwks: ISSUER + '/jwks', logout: ISSUER + '/session/end', revoke: ISSUER + '/token/revocation', introspect: ISSUER + '/token/introspection' };
const SCOPES = ['openid', 'profile', 'email', 'offline_access', 'attributes'];
const ENVS = [['production', 'Production'], ['staging', 'Staging'], ['development', 'Development']];
const APP_TYPES = [
  ['web', 'Website with a server', 'Node.js, PHP, Python, .NET, Java — has a backend that can keep a secret', 'server'],
  ['spa', 'Browser-only app', 'React / Vue / Angular with no own server — PKCE, no secret', 'grid'],
  ['mobile', 'Mobile app', 'Android, iOS, Flutter — PKCE, no secret', 'phone'],
  ['api', 'API / background service', 'No login screen — only checks tokens or exchanges data', 'plug'],
];
const CATEGORIES_APP = ['Sampledge product', 'Panel administration', 'Internal tool', 'Client-facing portal', 'Third-party application'];
const METHODS = [
  ['oidc', 'OpenID Connect (OIDC)', 'key', 'Best choice for login. Single sign-on, user details and roles in one standard flow.', 'Any app where people sign in — all Sampledge products.', true],
  ['oauth', 'OAuth 2.0', 'link', 'Gives an app permission to call APIs on a user’s behalf. Login works but with less user info.', 'Older apps that already speak OAuth 2.0 but not OIDC.', true],
  ['saml', 'SAML 2.0', 'building', 'Enterprise standard, XML-based.', 'Third-party enterprise tools that only support SAML.', true],
  ['rest', 'REST API', 'server', 'Server-to-server data exchange with client-credentials tokens. No user login.', 'Syncing users or data between back-ends.', false],
  ['apikey', 'API key', 'lock', 'One long secret key in a header. Simple, but no user identity.', 'Simple internal scripts and services.', false],
  ['jwt', 'JWT-based authentication', 'shield', 'App checks SampGuard-signed tokens itself using the public keys.', 'APIs and micro-services behind a login app.', false],
  ['webhook', 'Webhooks', 'bell', 'SampGuard notifies the app when users are created, changed or disabled.', 'Keeping app user lists in sync.', false],
  ['custom', 'Custom integration (adapter / gateway)', 'settings', 'For apps that cannot speak OIDC: a secure gateway signs users in and passes their identity to the app.', 'Legacy apps or apps whose code cannot be changed.', true],
];
const SHORT_T = { web: 'Web app', spa: 'Browser app', mobile: 'Mobile', api: 'API' }, SHORT_M = { oidc: 'OIDC', oauth: 'OAuth 2.0', saml: 'SAML 2.0', rest: 'REST API', apikey: 'API key', jwt: 'JWT', webhook: 'Webhooks', custom: 'Gateway' };
const methodOf = id => METHODS.find(m => m[0] === id) || METHODS[0];
const typeOf = id => APP_TYPES.find(t => t[0] === id) || APP_TYPES[0];
const CENTRAL_ROLES = ['Frequent Research Super Admin', 'MADP — Panel Administration', 'Security Admin', 'Support Admin', 'Workspace Admin', 'Employee', 'Client'];
const STATUS = { connected: ['Connected', 'ok'], testing: ['Testing', 'warn'], pending: ['Pending setup', 'mute'], inactive: ['Inactive', 'mute'], disconnected: ['Disconnected', 'bad'] };
const stBadge = s => `<span class="badge b-${STATUS[s]?.[1] || 'mute'}">${STATUS[s]?.[0] || s}</span>`;
const dot = (ok, t) => `<span class="flex" style="gap:6px;flex-wrap:nowrap;font-size:12.5px"><i class="sdot ${ok === true ? 'ok' : ok === false ? 'bad' : ''}"></i>${t}</span>`;
const genSecret = (p = 'sg_') => p + [...crypto.getRandomValues(new Uint8Array(20))].map(b => b.toString(16).padStart(2, '0')).join('');
const hostOf = u => { try { return new URL(u).hostname; } catch { return ''; } };
const clientIdFor = (a, env) => env === 'production' ? a.id : `${a.id}-${env === 'staging' ? 'stg' : 'dev'}`;
const isPublic = c => c.type === 'spa' || c.type === 'mobile';
STATE.connTab = 'apps'; STATE.connApp = null; STATE.connSec = 'general'; STATE.connMode = 'basic'; STATE.logF = { app: '', env: '', type: '', level: '', days: 7 };

function defaultMapping() {
  return [{ central: 'sub', label: 'User ID', app: 'user_id', share: true, mode: 'read', req: true }, ...FIELDS.filter(f => f.status === 'active' && !['password', 'terms'].includes(f.key)).map(f => ({ central: f.key, label: f.label, app: f.key, share: ['first_name', 'last_name', 'email', 'company', 'country', 'industry', 'job_title'].includes(f.key), mode: ['first_name', 'last_name', 'phone', 'job_title'].includes(f.key) ? 'edit' : 'read', req: f.key === 'email', sensitive: f.sensitive }))];
}
function defaultConn(a, i) {
  const base = a.url.replace(/\/+$/, ''), host = hostOf(base);
  const conn = {
    status: 'connected', method: 'oidc', type: 'web', stack: 'unknown', currentLogin: 'unknown', admin: 'kunal', version: ['2.4.1', '1.9.0', '3.0.2', '2.1.7', '4.2.0', '1.3.5', '2.0.0', '0.9.8', '1.6.3'][i % 9],
    description: a.tagline, category: a.id === 'madp' ? 'Panel administration' : 'Sampledge product', workspace: a.id === 'madp' ? 'MADP (all panels)' : 'All client workspaces', afterActivate: 'active',
    envs: {
      production: { redirects: [base + '/auth/callback'], signup: base + '/auth/signup-complete', logout: base + '/', origins: [base], domains: [host] },
      staging: { redirects: [`https://staging-${host}/auth/callback`], signup: `https://staging-${host}/auth/signup-complete`, logout: `https://staging-${host}/`, origins: [`https://staging-${host}`], domains: ['staging-' + host] },
      development: { redirects: ['http://localhost:3000/auth/callback'], signup: 'http://localhost:3000/auth/signup-complete', logout: 'http://localhost:3000/', origins: ['http://localhost:3000'], domains: ['localhost'] },
    },
    api: { base: base + '/api', version: 'v1', auth: 'oauth-cc', scope: 'users.read', headers: 'X-Request-ID', webhook: base + '/hooks/sampguard', webhookSecret: true, apiKey: false, timeout: 10, retries: 3, backoff: 'exponential' },
    secrets: Object.fromEntries(ENVS.map(([e], k) => [e, { set: true, rotated: now() - (20 + i * 7 + k * 3) * 864e5, history: [{ at: now() - (20 + i * 7 + k * 3) * 864e5, by: 'Kunal Sharma', what: 'created' }] }])),
    mapping: defaultMapping(), match: 'verified-email', missing: 'skip',
    appRoles: a.id === 'madp' ? ['Panel Administrator', 'Panel Manager', 'Viewer'] : ['Super Admin', 'Workspace Admin', 'User', 'Client Account'],
    roleMap: a.id === 'madp' ? { 'Frequent Research Super Admin': 'Panel Administrator', 'MADP — Panel Administration': 'Panel Administrator', 'Support Admin': 'Viewer' } : { 'Frequent Research Super Admin': 'Super Admin', 'Workspace Admin': 'Workspace Admin', 'Employee': 'User', 'Client': 'Client Account' },
    session: { singleLogout: true, backchannel: base + '/auth/backchannel-logout', idle: 30, absolute: 12 },
    lastSync: now() - (i + 1) * 23e4, lastSeen: now() - (i + 1) * 41e4, health: 99 - (i % 4), apiStatus: true, oidcStatus: true, configStatus: 'complete', lastTest: { at: now() - (i + 2) * 36e5, ok: true },
    logs: [],
  };
  const L = (mins, env, level, type, msg) => conn.logs.push({ at: now() - mins * 6e4, env, level, type, msg });
  L(5 + i, 'production', 'info', 'auth', 'Sign-in completed (Authorization Code + PKCE)');
  L(40 + i * 3, 'production', 'info', 'sync', 'User profile sync: 12 users updated');
  if (i % 3 === 1) L(95, 'production', 'error', 'token', 'Token rejected: audience did not match urn:sampguard:app:' + a.id + ' (app sent old audience)');
  if (i % 4 === 2) L(180, 'staging', 'error', 'webhook', 'Webhook delivery failed: HTTP 503 from app, retried 3 times');
  if (i % 5 === 0) L(260, 'production', 'warn', 'api', 'API slow response: 4.2 s (limit 10 s)');
  return conn;
}
APPS.forEach((a, i) => { a.conn = defaultConn(a, i); });
const ensureConn = a => { if (!a.conn) a.conn = defaultConn(a, APPS.indexOf(a)); return a.conn; };
// Demo: SampConnect still testing, with a realistic redirect problem to show error handling.
(() => { const c = appById('sampconnect').conn; c.status = 'testing'; c.envs.production.redirects = ['http://sampconnect.sampledge.com/auth/callback']; c.lastTest = { at: now() - 9e5, ok: false }; c.oidcStatus = false; c.configStatus = 'needs attention'; c.logs.unshift({ at: now() - 9e5, env: 'production', level: 'error', type: 'config', msg: 'Redirect URL rejected: production redirect must use https://' }); })();

/* ── Checks (shared by the wizard, the test button and the config page) ── */
function validateUrl(u, env) {
  if (!u) return 'Empty address';
  if (u.includes('*')) return env === 'development' ? null : 'Wildcards (*) are not allowed outside development';
  let x; try { x = new URL(u); } catch { return 'Not a valid address'; }
  if (x.hash) return 'Remove the # part';
  if (env !== 'development' && x.protocol !== 'https:') return 'Must start with https://';
  if (env === 'development' && x.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(x.hostname)) return 'http:// is only allowed for localhost';
  return null;
}
function runChecks(a, env = 'production') {
  const c = a.conn, e = c.envs[env], m = methodOf(c.method), login = m[5], pub = isPublic(c);
  const out = [];
  const T = (name, crit, result, label, msg = '', fix = '', step = null) => out.push({ name, crit, result, label, msg, fix, step });
  const apiOk = c.api.base && !validateUrl(c.api.base, env);
  T('Server connectivity', true, hostOf(a.url) ? 'pass' : 'fail', 'Configuration Required', 'The application URL is missing or invalid.', 'Enter the full https:// address of the app.', 0);
  T('API availability', false, c.method === 'saml' ? 'skip' : apiOk ? 'pass' : 'fail', 'API Connection Failed', `API base URL "${c.api.base || '—'}" is not reachable.`, 'Check the base URL and that the server allows SampGuard’s IP.', 4);
  T('OIDC discovery', true, ['oidc', 'oauth', 'jwt', 'custom'].includes(c.method) ? 'pass' : 'skip', '', '', '');
  const credOk = pub || (c.secrets[env] && c.secrets[env].set);
  T('Client credentials', true, credOk ? 'pass' : 'fail', 'Authentication Failed', `No client secret exists for ${env}.`, 'Generate credentials in the Credentials step.', 2);
  const badRedir = e.redirects.map(r => [r, validateUrl(r, env)]).find(x => x[1]);
  const outside = e.redirects.find(r => !e.domains.some(d => hostOf(r) === d || hostOf(r).endsWith('.' + d)));
  T('Redirect URLs', true, !login ? 'skip' : !e.redirects.length || badRedir || outside ? 'fail' : 'pass', 'Redirect URL Error', !e.redirects.length ? 'No return link is set.' : badRedir ? `${badRedir[0]} — ${badRedir[1]}.` : `${outside} is not inside the allowed domains (${e.domains.join(', ') || 'none'}).`, 'Fix the address so it is https and inside the app’s own domain.', 3);
  const flowOk = login && credOk && !badRedir && !outside && e.redirects.length;
  T('Authorization flow', true, !login ? 'skip' : flowOk ? 'pass' : 'fail', 'Authentication Failed', 'The test sign-in could not complete because of the problems above.', 'Fix the failed checks above, then run the test again.', null);
  T('Token generation', true, !login && c.method !== 'rest' ? 'skip' : flowOk || c.method === 'rest' ? 'pass' : 'fail', 'Authentication Failed', 'No token could be issued.', 'Fix credentials and redirect URLs.', 2);
  T('Token validation', true, !login && !['rest', 'jwt'].includes(c.method) ? 'skip' : flowOk || ['rest', 'jwt'].includes(c.method) ? 'pass' : 'fail', 'Authentication Failed', 'Issuer, audience, signature, state or nonce check failed.', 'Use the issuer and audience shown in Credentials exactly.', 2);
  T('User information', false, !login ? 'skip' : flowOk ? 'pass' : 'fail', 'Configuration Required', 'User details could not be read.', 'Make sure the “profile” and “email” scopes are requested.', 2);
  T('Logout', false, !login ? 'skip' : validateUrl(e.logout, env) ? 'fail' : 'pass', 'Redirect URL Error', `Logout page: ${validateUrl(e.logout, env) || ''}.`, 'Use an https page inside the app domain.', 3);
  const mapOk = c.mapping.some(x => x.central === 'email' && x.share);
  T('User profile mapping', true, mapOk ? 'pass' : 'fail', 'Configuration Required', 'Email is not shared, so SampGuard cannot match users.', 'Turn on sharing for Email in User fields.', 5);
  const roleOk = Object.values(c.roleMap).some(Boolean);
  T('Permission mapping', true, roleOk ? 'pass' : 'fail', 'Permission Mapping Required', 'No central role gives access to this app yet.', 'Map at least one central role to an app role.', 6);
  T('Webhook delivery', false, !c.api.webhook ? 'skip' : validateUrl(c.api.webhook, env) ? 'fail' : c.api.webhookSecret ? 'pass' : 'fail', 'API Connection Failed', validateUrl(c.api.webhook, env) ? 'Webhook URL is not valid.' : 'Webhook has no signing secret.', 'Fix the webhook URL and generate a signing secret.', 4);
  const crit = out.find(t => t.crit && t.result === 'fail'), any = out.find(t => t.result === 'fail');
  return { tests: out, ok: !crit, summary: crit ? crit.label : any ? any.label + ' (non-critical)' : 'Connected Successfully' };
}

/* ── Code & documents ── */
const envFile = (a, env, secret) => { const c = a.conn, e = c.envs[env]; return [
  `# SampGuard · ${a.name} · ${env}`, 'SAMPGUARD_ISSUER=' + ISSUER, 'SAMPGUARD_CLIENT_ID=' + clientIdFor(a, env),
  ...(isPublic(c) ? ['# no client secret — this app type uses PKCE'] : ['SAMPGUARD_CLIENT_SECRET=' + (secret || '<shown once — regenerate if lost>') + '   # SERVER ONLY']),
  'SAMPGUARD_REDIRECT_URI=' + (e.redirects[0] || ''), 'SAMPGUARD_POST_LOGOUT_REDIRECT_URI=' + e.logout, 'SAMPGUARD_SCOPES=openid profile email offline_access', 'SAMPGUARD_AUDIENCE=urn:sampguard:app:' + clientIdFor(a, env)].join('\n'); };
const SDK = {
  node: ['Node.js / Express', a => `// npm install openid-client@5 passport express-session
const { Issuer, Strategy } = require('openid-client');
const passport = require('passport');

async function setupSampGuard(app) {            // call once at start-up
  const issuer = await Issuer.discover(process.env.SAMPGUARD_ISSUER);
  const client = new issuer.Client({
    client_id: process.env.SAMPGUARD_CLIENT_ID,
    client_secret: process.env.SAMPGUARD_CLIENT_SECRET,
    redirect_uris: [process.env.SAMPGUARD_REDIRECT_URI],
    post_logout_redirect_uris: [process.env.SAMPGUARD_POST_LOGOUT_REDIRECT_URI],
    response_types: ['code'],
  });
  passport.use('sampguard', new Strategy(
    { client, usePKCE: true, params: { scope: process.env.SAMPGUARD_SCOPES } },
    (tokenSet, userinfo, done) => done(null, {
      id: userinfo.sub, email: userinfo.email,
      roles: tokenSet.claims().app_roles || [],
    })));
  app.get('/login', passport.authenticate('sampguard'));
  app.get('/auth/callback', passport.authenticate('sampguard',
    { successRedirect: '/', failureRedirect: '/login' }));
  app.get('/logout', (req, res) => req.logout(() => res.redirect(
    client.endSessionUrl({ post_logout_redirect_uri: process.env.SAMPGUARD_POST_LOGOUT_REDIRECT_URI }))));
}`],
  react: ['React / Vite (browser-only)', a => `// npm install oidc-client-ts
import { UserManager } from 'oidc-client-ts';

export const auth = new UserManager({
  authority: '${ISSUER}',
  client_id: '${a.id}',
  redirect_uri: window.location.origin + '/auth/callback',
  post_logout_redirect_uri: window.location.origin + '/',
  response_type: 'code',              // PKCE is automatic, no secret
  scope: 'openid profile email offline_access',
});
// Login:     auth.signinRedirect()
// Callback:  await auth.signinRedirectCallback()
// Logout:    auth.signoutRedirect()`],
  php: ['PHP', a => `// composer require jumbojett/openid-connect-php
use Jumbojett\\OpenIDConnectClient;

$oidc = new OpenIDConnectClient(getenv('SAMPGUARD_ISSUER'),
    getenv('SAMPGUARD_CLIENT_ID'), getenv('SAMPGUARD_CLIENT_SECRET'));
$oidc->setRedirectURL(getenv('SAMPGUARD_REDIRECT_URI'));
$oidc->setCodeChallengeMethod('S256');
$oidc->addScope(['openid', 'profile', 'email']);
$oidc->authenticate();                       // redirects, then returns here

$_SESSION['user'] = [
  'id'    => $oidc->requestUserInfo('sub'),
  'email' => $oidc->requestUserInfo('email'),
];`],
  python: ['Python (Flask)', a => `# pip install authlib flask requests
from authlib.integrations.flask_client import OAuth
oauth = OAuth(app)
oauth.register('sampguard',
    server_metadata_url='${EP.discovery}',
    client_id=os.environ['SAMPGUARD_CLIENT_ID'],
    client_secret=os.environ['SAMPGUARD_CLIENT_SECRET'],
    client_kwargs={'scope': 'openid profile email', 'code_challenge_method': 'S256'})

@app.route('/login')
def login():
    return oauth.sampguard.authorize_redirect(os.environ['SAMPGUARD_REDIRECT_URI'])

@app.route('/auth/callback')
def callback():
    token = oauth.sampguard.authorize_access_token()
    session['user'] = token['userinfo']
    return redirect('/')`],
  dotnet: ['.NET (ASP.NET Core)', a => `builder.Services.AddAuthentication(o => {
    o.DefaultScheme = CookieAuthenticationDefaults.AuthenticationScheme;
    o.DefaultChallengeScheme = OpenIdConnectDefaults.AuthenticationScheme;
  })
  .AddCookie()
  .AddOpenIdConnect(o => {
    o.Authority = "${ISSUER}";
    o.ClientId = builder.Configuration["SAMPGUARD_CLIENT_ID"];
    o.ClientSecret = builder.Configuration["SAMPGUARD_CLIENT_SECRET"];
    o.ResponseType = "code";
    o.UsePkce = true;
    o.Scope.Add("email");
    o.SaveTokens = true;
    o.GetClaimsFromUserInfoEndpoint = true;
  });`],
  mobile: ['Android / iOS / Flutter', a => `Use AppAuth (Android, iOS) or flutter_appauth:
issuer        ${ISSUER}
client_id     ${a.id}
redirect_uri  com.sampledge.${a.id}:/auth/callback
scopes        openid profile email offline_access
PKCE          S256 (default in AppAuth) — no client secret in the app
Store tokens in Keychain / Android Keystore.`],
  api: ['API token check (Node)', a => `// npm install jose
import { createRemoteJWKSet, jwtVerify } from 'jose';
const JWKS = createRemoteJWKSet(new URL('${EP.jwks}'));

export async function requireSampGuard(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: '${ISSUER}', audience: 'urn:sampguard:app:${a.id}',
    });                                   // checks signature, expiry, issuer, audience
    req.user = { id: payload.sub, roles: payload.app_roles || [] };
    next();
  } catch { res.status(401).json({ error: 'Please sign in again' }); }
}`],
  webhook: ['Webhook signature check', a => `// Header:  X-SampGuard-Signature: t=<unix time>,v1=<hex HMAC-SHA256>
// Signed:  "<t>.<raw request body>" with the webhook secret
const crypto = require('crypto');
function verify(rawBody, header, secret) {
  const { t, v1 } = Object.fromEntries(header.split(',').map(p => p.split('=')));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;   // stops replays
  const expected = crypto.createHmac('sha256', secret).update(t + '.' + rawBody).digest('hex');
  return expected.length === v1.length &&
    crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}`],
  gateway: ['Gateway for apps without OIDC', a => `# For legacy apps whose code cannot add OIDC:
# put oauth2-proxy in front of the app. It signs users in with SampGuard
# and passes their identity to the app in trusted headers.
oauth2-proxy \\
  --provider=oidc \\
  --oidc-issuer-url=${ISSUER} \\
  --client-id=${a.id} \\
  --client-secret-file=/run/secrets/sampguard_client_secret \\
  --cookie-secret-file=/run/secrets/cookie_secret \\
  --email-domain=* \\
  --code-challenge-method=S256 \\
  --pass-user-headers=true \\
  --upstream=http://legacy-app:8080
# The app reads X-Forwarded-Email / X-Forwarded-User.
# Only the proxy may reach the app (internal network), so headers can't be faked.`],
};
const SDK_FOR = { web: ['node', 'php', 'python', 'dotnet', 'gateway'], spa: ['react', 'api'], mobile: ['mobile', 'api'], api: ['api', 'webhook'] };
const codeBlock = (txt, id) => `<div class="cb"><button class="btn btn-sm cb-copy" data-copy="${id}">${ic('copy')}Copy</button><pre class="code" id="${id}">${esc(txt)}</pre></div>`;
function wireCopy(root) { $$('[data-copy]', root).forEach(b => b.onclick = () => { navigator.clipboard?.writeText($('#' + b.dataset.copy, root).textContent).catch(() => {}); toast('Copied', '', 'check'); }); }
const wireCp = root => $$('[data-cp]', root).forEach(b => b.onclick = () => { navigator.clipboard?.writeText(b.dataset.cp).catch(() => {}); toast('Copied', b.dataset.cp, 'check'); });
function guideMd(a) {
  const c = a.conn;
  return `# Connect ${a.name} to SampGuard

Method: ${methodOf(c.method)[1]} · App type: ${typeOf(c.type)[1]}

${ENVS.map(([e, n]) => `## ${n}
| Setting | Value |
|---|---|
| Issuer | ${ISSUER} |
| Discovery URL | ${EP.discovery} |
| Client ID | ${clientIdFor(a, e)} |
| Client secret | ${isPublic(c) ? 'not used (PKCE)' : 'sent separately, shown once, server only'} |
| Redirect URI(s) | ${c.envs[e].redirects.join(', ')} |
| Post-logout redirect | ${c.envs[e].logout} |
| Allowed origins | ${c.envs[e].origins.join(', ')} |
| Token audience | urn:sampguard:app:${clientIdFor(a, e)} |
`).join('\n')}
## Endpoints
Authorization ${EP.auth} · Token ${EP.token} · UserInfo ${EP.userinfo} · JWKS ${EP.jwks} · Logout ${EP.logout}
Scopes: ${SCOPES.join(', ')}

## Shared user fields
${c.mapping.filter(m => m.share).map(m => `- ${m.label} → \`${m.app}\` (${m.mode === 'edit' ? 'editable' : 'read-only'})`).join('\n')}

## Role mapping (claim \`app_roles\`)
${Object.entries(c.roleMap).filter(x => x[1]).map(([k, v]) => `- ${k} → ${v}`).join('\n')}

## Code
\`\`\`
${SDK[SDK_FOR[c.type][0]][1](a)}
\`\`\`

## Go-live checklist
- [ ] Secret only in server .env (never frontend, never Git)
- [ ] Redirect URI matches exactly, https in staging/production
- [ ] Validate issuer, audience, signature, state and nonce (the libraries above do this)
- [ ] Logout returns to SampGuard so every app signs out
- [ ] Screens are hidden using app_roles
- [ ] Connection test in the Admin Console passes
`;
}

/* ── Small popover menu ── */
function popMenu(btn, items) {
  $('.pmenu')?.remove();
  const r = btn.getBoundingClientRect(), m = document.createElement('div'); m.className = 'pmenu';
  m.style.cssText = `top:${Math.min(r.bottom + 6, innerHeight - 380)}px;left:${Math.min(r.left, innerWidth - 250)}px`;
  m.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : `<button data-pi="${i}" ${it[3] ? 'style="color:var(--bad)"' : ''}>${ic(it[0])}${it[1]}</button>`).join('');
  document.body.appendChild(m);
  $$('[data-pi]', m).forEach(b => b.onclick = e => { e.stopPropagation(); m.remove(); items[+b.dataset.pi][2](); });
  setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0);
}

/* ═══ Module page ═══ */
PAGES.connect = m => {
  if (STATE.connApp && appById(STATE.connApp)) return connDetail(m, appById(STATE.connApp));
  const tabs = [['apps', 'Applications', 'layers'], ['monitor', 'Monitoring & logs', 'activity'], ['plan', 'Integration plan', 'list'], ['dev', 'Developer kit', 'branch']];
  m.innerHTML = ph('plug', 'Application connections', 'One place to connect, test, activate and manage every Frequent Research application. The same guided process works for today’s tools and the ones you build next year.', `<button class="btn btn-acc" id="cNew">${ic('plus')}Connect application</button>`) +
    `<div class="flow">${['Register', 'Method', 'Credentials', 'URLs', 'Map fields', 'Permissions', 'Test', 'Activate'].map((s, i) => `<span class="fl"><b>${i + 1}</b>${s}</span>`).join(`<i>${ic('arrow')}</i>`)}</div>
    <div class="seg mt16">${tabs.map(t => `<button class="${STATE.connTab === t[0] ? 'on' : ''}" data-ct="${t[0]}">${ic(t[2], 'width:14px;height:14px;vertical-align:-2px;margin-right:4px')}${t[1]}</button>`).join('')}</div><div id="ctBody"></div>`;
  $$('[data-ct]', m).forEach(b => b.onclick = () => { STATE.connTab = b.dataset.ct; renderConsole(); });
  $('#cNew').onclick = () => guard('connect') && connectWizard();
  ({ apps: connApps, monitor: connMonitor, plan: connPlan, dev: connDev })[STATE.connTab]($('#ctBody', m));
};

function connApps(box) {
  const list = APPS.filter(a => a.status !== 'removed').map(a => (ensureConn(a), a));
  const cnt = s => list.filter(a => a.conn.status === s).length;
  box.innerHTML = `<div class="grid g4" style="margin-bottom:16px">${[['check2', cnt('connected'), 'Connected', 'ok'], ['activity', cnt('testing') + cnt('pending'), 'Pending / testing', 'warn'], ['ban', cnt('inactive'), 'Inactive', 'muted'], ['x', cnt('disconnected'), 'Disconnected', 'bad']].map(k => `<div class="card flex" style="gap:14px;padding:16px;flex-wrap:nowrap">${ichip(k[0], k[3], 'lg')}<div><b class="fh" style="font-size:26px">${k[1]}</b><div class="muted" style="font-size:13px">${k[2]}</div></div></div>`).join('')}</div>
  <div class="capps">${list.map(a => { const c = a.conn, err = c.logs.find(l => l.level === 'error'); return `<div class="capp">
    <div class="between" style="flex-wrap:nowrap;gap:12px"><div class="flex" style="gap:12px;flex-wrap:nowrap;min-width:0">${appLogo(a)}<div style="min-width:0"><b style="font-size:16px">${esc(a.name)}</b><div class="muted" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.url.replace('https://', ''))} · <span style="font-family:ui-monospace,monospace">${a.id}</span></div></div></div>${stBadge(c.status)}</div>
    <div class="kv mt12">
      <span>Type</span><b>${SHORT_T[c.type]}</b>
      <span>Method</span><b>${SHORT_M[c.method]}</b>
      <span>OIDC</span>${dot(['oidc', 'oauth'].includes(c.method) ? c.oidcStatus : null, ['oidc', 'oauth'].includes(c.method) ? (c.oidcStatus ? 'OK' : 'Error') : 'Not used')}
      <span>API</span>${dot(c.apiStatus, c.apiStatus ? 'OK' : 'Error')}
      <span>Last sync</span><b>${ago(c.lastSync)}</b>
      <span>Last login</span><b>${ago(c.lastSeen)}</b>
      <span>Config</span><b style="color:${c.configStatus === 'complete' ? 'var(--ok)' : 'var(--warn)'}">${c.configStatus === 'complete' ? 'Complete' : 'Needs fix'}</b>
      <span>Workspace</span><b title="${esc(c.workspace)}">${esc(c.workspace.replace('All client workspaces', 'All clients').replace('MADP (all panels)', 'MADP panels'))}</b>
      <span>Version</span><b>${esc(c.version)}</b>
      <span>Health</span><span class="flex" style="gap:8px;flex-wrap:nowrap"><span class="hbar" style="flex:1;min-width:60px"><i data-w="${c.health}%" style="background:linear-gradient(90deg,${c.health > 95 ? 'var(--ok)' : 'var(--warn)'},var(--acc2))"></i></span><b>${c.health}%</b></span>
    </div>
    ${err ? `<div class="alert err mt12" style="padding:8px 10px;font-size:12px">${ic('alert')}<div>${esc(err.msg)}</div></div>` : ''}
    <div class="flex mt12"><button class="btn btn-ghost btn-sm" data-open="${a.id}">${ic('settings')}Configuration</button><button class="btn btn-ghost btn-sm" data-test="${a.id}">${ic('play')}Test</button>
      ${c.status === 'connected' ? '' : c.status === 'disconnected' ? `<button class="btn btn-acc btn-sm" data-recon="${a.id}">${ic('refresh')}Reconnect</button>` : `<button class="btn btn-acc btn-sm" data-act="${a.id}">${ic('check')}Activate</button>`}
      <button class="btn btn-plain btn-sm" data-more="${a.id}" aria-label="More actions for ${esc(a.name)}">${ic('list')}More</button></div></div>`; }).join('')}</div>`;
  $$('[data-open]', box).forEach(b => b.onclick = () => { STATE.connApp = b.dataset.open; STATE.connSec = 'general'; renderConsole(); });
  $$('[data-test]', box).forEach(b => b.onclick = () => testModal(appById(b.dataset.test)));
  $$('[data-act]', box).forEach(b => b.onclick = () => guard('connect') && activate(appById(b.dataset.act)));
  $$('[data-recon]', box).forEach(b => b.onclick = () => guard('connect') && connectWizard(appById(b.dataset.recon), 2));
  $$('[data-more]', box).forEach(b => b.onclick = e => { e.stopPropagation(); appMenu(b, appById(b.dataset.more)); });
}
function appMenu(btn, a) {
  const c = a.conn, need = fn => () => guard('connect') && fn();
  popMenu(btn, [
    ['edit', 'Edit configuration', need(() => connectWizard(a, 0))],
    ['play', 'Test connection', () => testModal(a)],
    c.status === 'connected' ? ['ban', 'Deactivate', need(() => setStatus(a, 'inactive'))] : ['check', 'Activate', need(() => activate(a))],
    ['refresh', 'Reconnect', need(() => connectWizard(a, 2))],
    ['history', 'View logs', () => { STATE.connApp = a.id; STATE.connSec = 'logs'; renderConsole(); }],
    ['key', 'Regenerate credentials', need(() => regenerate(a, 'production'))],
    ['crown', 'Configure permissions', need(() => connectWizard(a, 6))],
    ['download', 'Download developer guide', () => { download(`SampGuard-${a.name}-setup.md`, guideMd(a), 'text/markdown'); toast('Guide downloaded', 'Send it to the app’s developer.', 'memo'); }],
    '-', ['x', 'Disconnect', need(() => disconnect(a)), true],
  ]);
}
function log(a, level, type, msg, env = 'production') { a.conn.logs.unshift({ at: now(), env, level, type, msg }); }
function setStatus(a, s) {
  const doIt = () => { a.conn.status = s; log(a, 'info', 'config', `Status changed to ${STATUS[s][0]} by ${viewer().name}`); audit('app.connection_' + s, a.name); renderConsole(); toast(`${a.name}: ${STATUS[s][0]}`, s === 'inactive' ? 'New sign-ins are refused. Configuration is kept.' : '', s === 'inactive' ? 'prohibited' : 'check'); };
  s === 'inactive' ? critical('deleteApp', `Deactivate connection of ${a.name}`, doIt) : doIt();
}
function disconnect(a) {
  modal(`Disconnect ${esc(a.name)}?`, `<p>Users will no longer sign in to <b>${esc(a.name)}</b> through SampGuard and its credentials are revoked. Configuration, field mapping and logs are <b>kept</b> so you can reconnect later.</p><div class="field"><label>Type <b>${esc(a.id)}</b> to confirm</label><input class="inp" id="dc" autocomplete="off"></div>`,
    [['Cancel', 'btn-plain', c => c()], ['Disconnect', 'btn-bad', (c, w) => { if ($('#dc', w).value !== a.id) return toast('Name does not match', '', 'prohibited'); c(); critical('deleteApp', `Disconnect ${a.name}`, () => { a.conn.status = 'disconnected'; ENVS.forEach(([e]) => { a.conn.secrets[e].set = false; a.conn.secrets[e].history.unshift({ at: now(), by: viewer().name, what: 'revoked' }); }); log(a, 'warn', 'config', 'Disconnected — credentials revoked'); audit('app.disconnected', a.name); renderConsole(); toast('Disconnected', 'Credentials revoked. Use Reconnect to restore.', 'prohibited'); }); }]]);
}
function regenerate(a, env) {
  if (isPublic(a.conn)) return toast('No secret to rotate', 'This app type uses PKCE.', 'bulb');
  modal(`Regenerate ${esc(a.name)} credentials`, `<div class="field" style="margin-top:0"><label>Environment</label><select class="inp" id="rgE">${ENVS.map(e => `<option value="${e[0]}" ${e[0] === env ? 'selected' : ''}>${e[1]}</option>`).join('')}</select></div><div class="field"><label>Old secret</label><select class="inp" id="rgO"><option value="24">Keeps working for 24 hours (no downtime)</option><option value="0">Stop immediately (if it leaked)</option></select></div>`,
    [['Cancel', 'btn-plain', c => c()], ['Regenerate', 'btn-acc', (c, w) => { const e = $('#rgE', w).value, grace = $('#rgO', w).value, sec = genSecret(); const s = a.conn.secrets[e]; s.set = true; s.rotated = now(); s.history.unshift({ at: now(), by: viewer().name, what: grace === '0' ? 'rotated · old revoked now' : 'rotated · old valid 24 h' }); log(a, 'info', 'config', `Credentials regenerated for ${e}`, e); audit('client.secret_rotated', `${a.name} (${e})`); c();
      modal('New secret — shown once', `<div class="alert err">${ic('alert')}<div>Copy it now into the app’s <b>server</b> .env. SampGuard keeps only a hash and can never show it again.</div></div>${codeBlock(envFile(a, e, sec), 'rgEnv')}`, [['Download .env', 'btn-ghost', () => download(`${clientIdFor(a, e)}.env`, envFile(a, e, sec), 'text/plain')], ['I saved it', 'btn-acc', x => { x(); renderConsole(); }]], { wide: true, onOpen: wireCopy }); }]]);
}
function testView(r, dev) {
  return `<div class="tsum ${r.ok ? 'ok' : 'bad'}">${ichip(r.ok ? 'check2' : 'alert', r.ok ? 'ok' : 'bad', 'lg')}<div><b style="font-size:17px">${esc(r.summary)}</b><div class="muted" style="font-size:12.5px">${r.tests.filter(t => t.result === 'pass').length} passed · ${r.tests.filter(t => t.result === 'fail').length} failed · ${r.tests.filter(t => t.result === 'skip').length} not needed for this method</div></div></div>
    <div class="grid mt12" style="gap:6px">${r.tests.map(t => `<div class="trow ${t.result}">${ichip(t.result === 'pass' ? 'check' : t.result === 'fail' ? 'x' : 'circle', t.result === 'pass' ? 'ok' : t.result === 'fail' ? 'bad' : 'muted', 'sm')}<div style="flex:1;min-width:0"><b>${t.name}</b>${t.crit ? ' <span class="badge b-mute" style="font-size:9.5px">critical</span>' : ''}${t.result === 'fail' ? `<div class="tfix"><b style="color:var(--bad)">${esc(t.label)}:</b> ${esc(t.msg)}<br><b>How to fix:</b> ${esc(t.fix)}</div>` : t.result === 'skip' ? '<span class="muted" style="font-size:12px"> — not needed</span>' : ''}</div>${t.result === 'fail' && t.step != null ? `<button class="btn btn-ghost btn-sm" data-fixstep="${t.step}">Fix</button>` : ''}</div>`).join('')}</div>
    ${dev ? `<details class="mt12"><summary class="muted" style="cursor:pointer;font-size:12.5px;font-weight:700">Debug details (developer mode)</summary><pre class="code mt8">${esc(JSON.stringify({ issuer: ISSUER, discovery: EP.discovery, checks: r.tests.map(t => ({ check: t.name, result: t.result })), note: 'tokens and secrets are never shown in diagnostics' }, null, 2))}</pre></details>` : ''}`;
}
async function testModal(a, env = 'production') {
  const mm = modal(`Test ${esc(a.name)} · ${env}`, `<div class="flex" style="gap:10px">${ichip('activity', 'acc')}<b>Running 13 checks…</b></div><div class="hbar mt12"><i id="tp" style="width:0;background:linear-gradient(90deg,var(--acc),var(--acc2));transition:width .9s"></i></div>`, [], { wide: true });
  requestAnimationFrame(() => { const p = $('#tp', mm.el); if (p) p.style.width = '100%'; });
  await sleep(900);
  if (!document.body.contains(mm.el)) return;
  const r = runChecks(a, env); a.conn.lastTest = { at: now(), ok: r.ok }; a.conn.oidcStatus = r.tests.find(t => t.name === 'Authorization flow').result !== 'fail'; a.conn.configStatus = r.ok ? 'complete' : 'needs attention';
  log(a, r.ok ? 'info' : 'error', 'config', `Connection test (${env}): ${r.summary}`, env); audit('connect.tested', `${a.name}: ${r.summary}`, r.ok ? 'success' : 'failure');
  $('.mb', mm.el).innerHTML = testView(r, STATE.connMode === 'developer');
  const mf = document.createElement('div'); mf.className = 'mf'; mf.innerHTML = `<button class="btn btn-ghost" data-z="c">Close</button>${r.ok && a.conn.status !== 'connected' ? `<button class="btn btn-acc" data-z="a">${ic('check')}Activate now</button>` : ''}`; $('.modal', mm.el).appendChild(mf);
  $('[data-z="c"]', mf).onclick = () => { mm.close(); renderConsole(); };
  $('[data-z="a"]', mf)?.addEventListener('click', () => { mm.close(); activate(a); });
  $$('[data-fixstep]', mm.el).forEach(b => b.onclick = () => { mm.close(); if (guard('connect')) connectWizard(a, +b.dataset.fixstep, env); });
}
function activate(a) {
  const r = runChecks(a);
  if (!r.ok) { toast('Cannot activate yet', `${r.summary}. Critical checks must pass first.`, 'prohibited'); return testModal(a); }
  a.conn.status = 'connected'; a.conn.configStatus = 'complete'; a.conn.oidcStatus = true; a.conn.lastTest = { at: now(), ok: true }; a.status = 'active'; a.visible = true;
  log(a, 'info', 'config', `Activated by ${viewer().name}: centralized login, role mapping and profile sync enabled`); audit('app.activated', a.name);
  renderConsole(); confetti(); toast(`${a.name} is live`, 'Assigned users can now open it with one login.', 'party');
}

/* ═══ Per-application configuration page (13 sections) ═══ */
const SECTIONS = [['general', 'General information', 'info'], ['creds', 'Application credentials', 'key'], ['oidc', 'OIDC configuration', 'shield'], ['oauth', 'OAuth configuration', 'link'], ['api', 'API configuration', 'server'], ['urls', 'Redirect & callback URLs', 'arrow'], ['fields', 'User profile mapping', 'users'], ['roles', 'Role & permission mapping', 'crown'], ['hooks', 'Webhook configuration', 'bell'], ['security', 'Security settings', 'lock'], ['envs', 'Environments', 'layers'], ['logs', 'Connection logs', 'history'], ['diag', 'Testing & diagnostics', 'activity']];
const WSTEP = { general: 0, creds: 2, oidc: 1, oauth: 1, api: 4, urls: 3, fields: 5, roles: 6, hooks: 4, security: 3, envs: 3 };
function connDetail(m, a) {
  const c = a.conn, sec = STATE.connSec;
  const row = (k, v, copy) => `<div class="cfg"><span>${k}</span><code>${esc(v)}</code>${copy ? `<button class="btn btn-plain btn-sm" data-cp="${esc(v)}" aria-label="Copy ${k}">${ic('copy')}</button>` : '<span></span>'}</div>`;
  const masked = (k, e) => `<div class="cfg"><span>${k}</span><code>${isPublic(c) ? 'not used — PKCE' : c.secrets[e].set ? '•••••••••••• stored as hash · rotated ' + ago(c.secrets[e].rotated) : 'not set'}</code><button class="btn btn-ghost btn-sm" data-regen="${e}">${ic('refresh')}Regenerate</button></div>`;
  const S = {
    general: () => [['Application name', a.name], ['Application ID', a.id], ['URL', a.url], ['Description', c.description], ['Category', c.category], ['Type', typeOf(c.type)[1]], ['Administrator', ADMINS.find(x => x.id === c.admin)?.name || '—'], ['Workspace', c.workspace], ['Version', c.version], ['Status', STATUS[c.status][0]], ['Technology stack', c.stack === 'unknown' ? 'Not inspected yet' : (STACKS.find(s => s[0] === c.stack) || [0, c.stack])[1]]].map(x => row(x[0], x[1], x[0] === 'Application ID' || x[0] === 'URL')).join(''),
    creds: () => ENVS.map(([e, n]) => `<h4 class="ch">${n}</h4>${row('Client ID', clientIdFor(a, e), true)}${masked('Client secret', e)}`).join('') + `<h4 class="ch">Change history</h4>${ENVS.flatMap(([e]) => c.secrets[e].history.map(h => ({ ...h, e }))).sort((x, y) => y.at - x.at).slice(0, 8).map(h => `<div class="between glass mt4" style="padding:8px 12px;font-size:12.5px"><span><b>${h.e}</b> · ${esc(h.what)}</span><span class="muted">${esc(h.by)} · ${ago(h.at)}</span></div>`).join('')}<p class="help mt8">Each application and each environment has its own secret. Secrets are encrypted at rest and never shown again after creation.</p>`,
    oidc: () => [['Issuer', ISSUER], ['Discovery URL', EP.discovery], ['Authorization endpoint', EP.auth], ['Token endpoint', EP.token], ['UserInfo endpoint', EP.userinfo], ['JWKS endpoint', EP.jwks], ['Logout endpoint', EP.logout], ['Scopes', SCOPES.join(' ')], ['Flow', 'Authorization Code + PKCE (S256)'], ['Token audience', 'urn:sampguard:app:' + a.id], ['ID token signing', 'RS256 / ES256 (keys rotate, published at JWKS)']].map(x => row(x[0], x[1], true)).join(''),
    oauth: () => [['Grant types', 'authorization_code, refresh_token' + (c.api.auth === 'oauth-cc' ? ', client_credentials' : '')], ['Access token lifetime', '10 minutes'], ['Refresh token', '30 days, rotates on every use, revoked on logout'], ['Revocation endpoint', EP.revoke], ['Introspection endpoint', EP.introspect], ['Implicit / password grant', 'Disabled (not secure)']].map(x => row(x[0], x[1], x[0].includes('endpoint'))).join(''),
    api: () => [['Base API URL', c.api.base || '—'], ['API version', c.api.version], ['Authentication type', { 'oauth-cc': 'OAuth client credentials', apikey: 'API key', jwt: 'JWT', none: 'None' }[c.api.auth]], ['Token URL', EP.token], ['Authorization URL', EP.auth], ['Scope', c.api.scope], ['Required headers', c.api.headers], ['Request timeout', c.api.timeout + ' s'], ['Retry policy', `${c.api.retries} retries, ${c.api.backoff} back-off`]].map(x => row(x[0], x[1], ['Base API URL', 'Token URL'].includes(x[0]))).join('') + `<div class="cfg"><span>API key</span><code>${c.api.apiKey ? '•••••••• stored as hash' : 'not used'}</code><span></span></div>`,
    urls: () => ENVS.map(([e, n]) => { const v = c.envs[e]; return `<h4 class="ch">${n}</h4>${v.redirects.map(r => row('Login callback', r, true)).join('')}${row('Signup redirect', v.signup || '—', !!v.signup)}${row('Post-logout redirect', v.logout || '—', !!v.logout)}${row('Allowed origins', v.origins.join(', ') || '—', false)}${row('Allowed domains', v.domains.join(', ') || '—', false)}${v.redirects.map(r => validateUrl(r, e)).filter(Boolean).map(err => `<div class="alert err mt4" style="padding:8px 10px;font-size:12px">${ic('alert')}<div>${esc(err)}</div></div>`).join('')}`; }).join(''),
    fields: () => `<div class="tbl"><table><thead><tr><th>Central field</th><th>App field</th><th>Shared</th><th>Access</th></tr></thead><tbody>${c.mapping.map(x => `<tr><td><b>${esc(x.label)}</b>${x.sensitive ? ' <span class="badge b-warn">sensitive · consent</span>' : ''}</td><td style="font-family:ui-monospace,monospace;font-size:12.5px">${esc(x.app)}</td><td>${x.share ? '<span class="badge b-ok">yes</span>' : '<span class="badge b-mute">no</span>'}</td><td>${x.mode === 'edit' ? 'editable' : 'read-only'}</td></tr>`).join('')}</tbody></table></div><p class="help mt8">Duplicates: ${{ 'verified-email': 'linked by verified email', 'employee-id': 'linked by employee / user ID', manual: 'sent to admin review' }[c.match]}. Missing app fields: ${{ skip: 'skipped', custom: 'sent under “attributes”', block: 'sync stops and admin is alerted' }[c.missing]}.</p>`,
    roles: () => `<div class="tbl"><table><thead><tr><th>Central role</th><th>${esc(a.name)} role</th></tr></thead><tbody>${CENTRAL_ROLES.map(r => `<tr><td>${esc(r)}</td><td>${c.roleMap[r] ? `<b>${esc(c.roleMap[r])}</b>` : '<span class="muted">No access</span>'}</td></tr>`).join('')}</tbody></table></div><p class="help mt8">SSO never means access to everything: only users assigned to ${esc(a.name)} with a mapped role can open it.</p>`,
    hooks: () => [['Webhook URL', c.api.webhook || '—'], ['Signing secret', c.api.webhookSecret ? '•••••••• stored as hash' : 'not set'], ['Signature header', 'X-SampGuard-Signature (HMAC-SHA256, 5-minute replay window)'], ['Events', 'user.created, user.updated, user.disabled, user.deleted, role.changed'], ['Retries', `${c.api.retries}, ${c.api.backoff} back-off`]].map(x => row(x[0], x[1], x[0] === 'Webhook URL' && !!c.api.webhook)).join(''),
    security: () => [['HTTPS', 'Required in staging and production'], ['PKCE', 'Required (S256)'], ['Checks', 'issuer, audience, signature, expiry, state, nonce'], ['Replay protection', 'state + nonce + one-time codes; webhook timestamps'], ['Single logout', c.session.singleLogout ? 'On — back-channel ' + c.session.backchannel : 'Off'], ['Session', `idle ${c.session.idle} min · max ${c.session.absolute} h`], ['Access', 'Assigned users only (role-based visibility)'], ['Credentials', 'Encrypted at rest · per app · per environment']].map(x => row(x[0], x[1])).join(''),
    envs: () => `<div class="grid g3">${ENVS.map(([e, n]) => `<div class="card" style="padding:14px"><b>${n}</b><div class="muted mt4" style="font-size:12px;font-family:ui-monospace,monospace">${clientIdFor(a, e)}</div><div class="mt8">${!c.envs[e].redirects.length ? '<span class="badge b-mute">not set up</span>' : c.envs[e].redirects.map(r => validateUrl(r, e)).some(Boolean) ? '<span class="badge b-bad">URL error</span>' : '<span class="badge b-ok">URLs valid</span>'} ${c.secrets[e].set || isPublic(c) ? '<span class="badge b-ok">credentials</span>' : '<span class="badge b-warn">no credentials</span>'}</div></div>`).join('')}</div><p class="help mt8">Development, staging and production never share credentials.</p>`,
    logs: () => `<div class="tbl"><table><thead><tr><th>When</th><th>Env</th><th>Type</th><th>Level</th><th>Message</th></tr></thead><tbody>${c.logs.slice(0, 40).map(l => `<tr><td class="muted" style="white-space:nowrap">${ago(l.at)}</td><td>${l.env}</td><td>${l.type}</td><td>${badge(l.level === 'error' ? 'failure' : l.level === 'warn' ? 'pending' : 'success')}</td><td>${esc(l.msg)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted" style="text-align:center;padding:20px">No entries yet.</td></tr>'}</tbody></table></div><p class="help mt8">Tokens, passwords and secrets are never written to logs.</p>`,
    diag: () => `${c.lastTest ? `<div class="tsum ${c.lastTest.ok ? 'ok' : 'bad'}">${ichip(c.lastTest.ok ? 'check2' : 'alert', c.lastTest.ok ? 'ok' : 'bad')}<div><b>Last test ${c.lastTest.ok ? 'passed' : 'failed'}</b><div class="muted" style="font-size:12.5px">${ago(c.lastTest.at)}</div></div></div>` : '<p class="muted">Not tested yet.</p>'}<div class="flex mt12">${ENVS.map(([e, n]) => `<button class="btn btn-ghost btn-sm" data-tenv="${e}">${ic('play')}Test ${n}</button>`).join('')}</div>`,
  };
  m.innerHTML = `<button class="btn btn-plain btn-sm" id="cBack">${ic('arrow', 'transform:rotate(180deg)')}All applications</button>
    <div class="between mt12"><div class="flex" style="gap:14px">${appLogo(a, 'lg')}<div><h1 class="fh" style="font-size:28px">${esc(a.name)}</h1><div class="flex mt4">${stBadge(c.status)}<span class="badge b-mute">${esc(methodOf(c.method)[1])}</span><span class="badge b-mute">${esc(typeOf(c.type)[1])}</span></div></div></div>
      <div class="flex"><button class="btn btn-ghost btn-sm" id="dTest">${ic('play')}Test</button><button class="btn btn-ghost btn-sm" id="dGuide">${ic('download')}Developer guide</button><button class="btn btn-acc btn-sm" id="dEdit">${ic('edit')}Edit in wizard</button><button class="btn btn-plain btn-sm" id="dMore">${ic('list')}More</button></div></div>
    <div class="cdet mt16"><div class="cnav">${SECTIONS.map((s, i) => `<button class="${s[0] === sec ? 'on' : ''}" data-sec="${s[0]}"><span class="sn">${i + 1}</span>${s[1]}</button>`).join('')}</div>
      <div class="card" style="min-width:0"><div class="between" style="margin-bottom:12px"><h3 class="flex" style="gap:10px">${ichip(SECTIONS.find(s => s[0] === sec)[2], 'acc', 'sm')} ${SECTIONS.find(s => s[0] === sec)[1]}</h3>${WSTEP[sec] != null ? `<button class="btn btn-ghost btn-sm" data-wstep="${WSTEP[sec]}">${ic('edit')}Edit</button>` : ''}</div>${S[sec]()}</div></div>`;
  $('#cBack').onclick = () => { STATE.connApp = null; renderConsole(); };
  $$('[data-sec]', m).forEach(b => b.onclick = () => { STATE.connSec = b.dataset.sec; renderConsole(); });
  wireCp(m);
  $$('[data-regen]', m).forEach(b => b.onclick = () => guard('connect', 'full') && regenerate(a, b.dataset.regen));
  $$('[data-wstep]', m).forEach(b => b.onclick = () => guard('connect') && connectWizard(a, +b.dataset.wstep));
  $$('[data-tenv]', m).forEach(b => b.onclick = () => testModal(a, b.dataset.tenv));
  $('#dTest').onclick = () => testModal(a); $('#dEdit').onclick = () => guard('connect') && connectWizard(a, 0);
  $('#dGuide').onclick = () => { download(`SampGuard-${a.name}-setup.md`, guideMd(a), 'text/markdown'); toast('Guide downloaded', '', 'memo'); };
  $('#dMore').onclick = e => { e.stopPropagation(); appMenu($('#dMore'), a); };
}

/* ═══ Monitoring & logs ═══ */
function connMonitor(box) {
  const f = STATE.logF, all = APPS.flatMap(a => (ensureConn(a).logs || []).map(l => ({ ...l, app: a })));
  const since = now() - f.days * 864e5;
  const rows = all.filter(l => l.at >= since && (!f.app || l.app.id === f.app) && (!f.env || l.env === f.env) && (!f.type || l.type === f.type) && (!f.level || l.level === f.level)).sort((x, y) => y.at - x.at);
  const err = t => all.filter(l => l.level === 'error' && l.type === t && l.at >= since).length;
  const conns = APPS.map(a => a.conn), last = Math.max(...conns.map(c => c.lastSync || 0));
  box.innerHTML = `<div class="grid g4">${[['layers', conns.length, 'Total applications', 'acc'], ['check2', conns.filter(c => c.status === 'connected').length, 'Active connections', 'ok'], ['alert', conns.filter(c => c.lastTest && !c.lastTest.ok).length, 'Failed connections', 'bad'], ['server', err('api'), 'API errors', 'warn'], ['lock', err('auth') + err('config'), 'Auth / config failures', 'bad'], ['shield', err('token'), 'Token validation failures', 'bad'], ['bell', err('webhook'), 'Webhook failures', 'warn'], ['refresh', ago(last), 'Last synchronization', 'acc'], ['activity', Math.round(conns.reduce((s, c) => s + c.health, 0) / conns.length) + '%', 'Average availability', 'ok']].map(k => `<div class="card flex" style="gap:12px;padding:14px;flex-wrap:nowrap">${ichip(k[0], k[3])}<div><b class="fh" style="font-size:22px">${k[1]}</b><div class="muted" style="font-size:12px">${k[2]}</div></div></div>`).join('')}</div>
    <div class="flex mt16" style="gap:8px"><select class="inp" data-lf="app" style="width:auto" aria-label="Application"><option value="">All applications</option>${APPS.map(a => `<option value="${a.id}" ${f.app === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
      <select class="inp" data-lf="env" style="width:auto" aria-label="Environment"><option value="">All environments</option>${ENVS.map(e => `<option value="${e[0]}" ${f.env === e[0] ? 'selected' : ''}>${e[1]}</option>`).join('')}</select>
      <select class="inp" data-lf="type" style="width:auto" aria-label="Error type"><option value="">All types</option>${['auth', 'token', 'api', 'webhook', 'sync', 'config'].map(t => `<option ${f.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <select class="inp" data-lf="level" style="width:auto" aria-label="Level"><option value="">All levels</option>${['error', 'warn', 'info'].map(t => `<option ${f.level === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <select class="inp" data-lf="days" style="width:auto" aria-label="Date range">${[[1, 'Last 24 hours'], [7, 'Last 7 days'], [30, 'Last 30 days']].map(d => `<option value="${d[0]}" ${+f.days === d[0] ? 'selected' : ''}>${d[1]}</option>`).join('')}</select>
      <button class="btn btn-ghost btn-sm" id="lgCsv">${ic('download')}Export report</button></div>
    <div class="tbl mt12"><table><thead><tr><th>When</th><th>Application</th><th>Env</th><th>Type</th><th>Level</th><th>Message</th></tr></thead><tbody>${rows.slice(0, 60).map(l => `<tr><td class="muted" style="white-space:nowrap">${ago(l.at)}</td><td><span class="flex" style="gap:8px;flex-wrap:nowrap">${appLogo(l.app, 'sm')}${esc(l.app.name)}</span></td><td>${l.env}</td><td>${l.type}</td><td>${badge(l.level === 'error' ? 'failure' : l.level === 'warn' ? 'pending' : 'success')}</td><td>${esc(l.msg)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:24px">No log entries match.</td></tr>'}</tbody></table></div>
    <div class="card mt16"><h3>Recent configuration changes</h3><div class="timeline mt12">${STATE.audit.filter(e => /^(app|client|connect|provider)/.test(e.action)).slice(0, 6).map(e => `<div class="act">${ichip(...actIcon(e))}<div style="flex:1;font-size:13px"><b>${esc(e.action)}</b><div class="muted">${esc(e.detail)} · ${esc(e.actor)}</div></div><span class="muted" style="font-size:11.5px">${ago(e.at)}</span></div>`).join('') || '<p class="muted">No changes yet.</p>'}</div></div>`;
  $$('[data-lf]', box).forEach(s => s.onchange = () => { f[s.dataset.lf] = s.value; renderConsole(); });
  $('#lgCsv').onclick = () => { download('sampguard-connection-logs.csv', ['time,application,environment,type,level,message', ...rows.map(l => [new Date(l.at).toISOString(), l.app.name, l.env, l.type, l.level, l.msg].map(csvCell).join(','))].join('\n')); toast('Report exported', `${rows.length} entries · no secrets or tokens included`, 'memo'); };
}

/* ═══ Integration plan (per app, before changing any live login) ═══ */
const STACKS = [['unknown', 'Not inspected yet'], ['node', 'Node.js / Express'], ['react', 'React SPA + API'], ['next', 'Next.js'], ['php', 'PHP / Laravel'], ['python', 'Python / Django / Flask'], ['dotnet', '.NET'], ['java', 'Java / Spring'], ['mobile', 'Mobile app'], ['legacy', 'Legacy / code cannot be changed']];
function planFor(c) {
  if (c.stack === 'unknown') return ['To be decided', 'mute', 'Inspect the code and current login first.', '—'];
  if (c.stack === 'legacy') return ['Adapter / gateway', 'warn', 'oauth2-proxy in front of the app; app reads identity headers.', '2–3 days'];
  if (c.currentLogin === 'other-sso') return ['Re-point existing SSO', 'ok', 'App already speaks OIDC/SAML — change issuer and credentials.', '½ day'];
  return [['react', 'mobile'].includes(c.stack) ? 'Native OIDC (PKCE)' : 'Native OIDC + SDK template', 'ok', 'Add the SDK template; keep the old login behind a switch until tested.', c.currentLogin === 'own' ? '2–4 days (user migration)' : '1–2 days'];
}
function connPlan(box) {
  const list = APPS.filter(a => a.status !== 'removed');
  const done = list.filter(a => a.conn.stack !== 'unknown').length;
  box.innerHTML = `<div class="alert ${done === list.length ? 'ok' : 'info'}">${ic(done === list.length ? 'check' : 'info')}<div><b>${done} of ${list.length} applications inspected.</b> Before any existing login is changed, record each app’s technology stack and current login. The recommended path then appears automatically. Nothing changes in the live apps from this page.</div></div>
    <div class="tbl mt12"><table><thead><tr><th>Application</th><th>Technology stack</th><th>Current login</th><th>Recommended path</th><th>Effort</th></tr></thead><tbody>${list.map(a => { const c = a.conn, p = planFor(c); return `<tr><td><span class="flex" style="gap:8px;flex-wrap:nowrap">${appLogo(a, 'sm')}<b>${esc(a.name)}</b></span></td>
      <td><select class="inp" data-stack="${a.id}" style="padding:6px 10px;font-size:13px" aria-label="Stack of ${esc(a.name)}">${STACKS.map(s => `<option value="${s[0]}" ${c.stack === s[0] ? 'selected' : ''}>${s[1]}</option>`).join('')}</select></td>
      <td><select class="inp" data-cur="${a.id}" style="padding:6px 10px;font-size:13px" aria-label="Current login of ${esc(a.name)}">${[['unknown', 'Not known yet'], ['own', 'Own username/password'], ['other-sso', 'Already uses SSO (OIDC/SAML)'], ['none', 'No login yet (new app)']].map(s => `<option value="${s[0]}" ${c.currentLogin === s[0] ? 'selected' : ''}>${s[1]}</option>`).join('')}</select></td>
      <td><span class="badge b-${p[1]}">${p[0]}</span><div class="muted" style="font-size:12px;margin-top:4px">${p[2]}</div></td><td>${p[3]}</td></tr>`; }).join('')}</tbody></table></div>
    <div class="grid g3 mt16">${[['key', 'Native OIDC', 'App code adds an OIDC library (templates in Developer kit). Best for all Sampledge products.', 'ok'], ['branch', 'SDK template', 'Copy-ready code for Node, React, PHP, Python, .NET and mobile — same steps for every new product.', 'acc'], ['shield', 'Adapter / gateway', 'For apps whose code cannot change: a proxy signs users in and passes identity. Limit: roles come from headers, not inside the app.', 'warn']].map(k => `<div class="card">${ichip(k[0], k[3])}<h3 class="mt8">${k[1]}</h3><p class="muted" style="font-size:13px">${k[2]}</p></div>`).join('')}</div>`;
  $$('[data-stack]', box).forEach(s => s.onchange = () => { if (!guard('connect')) return renderConsole(); appById(s.dataset.stack).conn.stack = s.value; audit('connect.plan_updated', `${appById(s.dataset.stack).name}: ${s.selectedOptions[0].text}`); renderConsole(); });
  $$('[data-cur]', box).forEach(s => s.onchange = () => { if (!guard('connect')) return renderConsole(); appById(s.dataset.cur).conn.currentLogin = s.value; renderConsole(); });
}

/* ═══ Developer kit ═══ */
function connDev(box) {
  const demo = appById('sampbidx'); STATE.sdk = STATE.sdk || 'node';
  box.innerHTML = `<div class="grid" style="grid-template-columns:260px 1fr;gap:16px;align-items:start"><div class="card" style="padding:10px">${Object.entries(SDK).map(([k, v]) => `<button class="nitem ${STATE.sdk === k ? 'on' : ''}" data-sdk="${k}">${ic(k === 'gateway' ? 'shield' : k === 'webhook' ? 'bell' : k === 'api' ? 'plug' : 'branch')}${v[0]}</button>`).join('')}</div>
    <div style="min-width:0"><div class="card"><div class="between"><h3>${SDK[STATE.sdk][0]}</h3><span class="muted" style="font-size:12px">example values for SampBidx — the wizard fills in each app’s own</span></div><div class="mt12">${codeBlock(SDK[STATE.sdk][1](demo), 'sdkC')}</div></div>
    <div class="grid g2 mt16"><div class="card" style="min-width:0"><h3>Endpoints</h3><div class="mt8">${Object.entries(EP).map(([k, v]) => `<div class="cfg"><span>${k}</span><code>${v}</code><button class="btn btn-plain btn-sm" data-cp="${v}" aria-label="Copy ${k}">${ic('copy')}</button></div>`).join('')}</div></div>
    <div class="card"><h3>Same steps for every future app</h3><div class="grid mt12" style="gap:8px">${['Connect application → fill the guided steps', 'Give the developer the downloaded guide', 'Developer pastes the template for their stack', 'Run Test → Activate'].map((t, i) => `<div class="flex glass" style="padding:9px 12px;gap:10px;flex-wrap:nowrap"><span class="ichip sm" style="--t:var(--acc);font-weight:800">${i + 1}</span><span style="font-size:13.5px">${t}</span></div>`).join('')}</div><p class="help mt12">Works with separate databases and servers: apps only need HTTPS access to ${ISSUER}.</p></div></div></div></div>`;
  wireCopy(box); wireCp(box);
  $$('[data-sdk]', box).forEach(b => b.onclick = () => { STATE.sdk = b.dataset.sdk; renderConsole(); });
}

/* ═══ Guided connection wizard (9 steps; Basic hides step 5) ═══ */
const WSTEPS = ['Application', 'Method', 'Credentials', 'URLs', 'API & server', 'User fields', 'Permissions', 'Test', 'Activate'];
function connectWizard(existing, startStep = 0, startEnv = 'production') {
  const blank = () => ({ id: '', name: '', tagline: '', logo: null, kind: 'Sampledge product', status: 'active', visible: true, url: 'https://', cats: ['B2B'], users: 0 });
  const emptyEnv = () => ({ redirects: [], signup: '', logout: '', origins: [], domains: [] });
  const newConn = () => { const cc = defaultConn({ ...blank(), url: 'https://app.example.com', id: 'new' }, 0); return Object.assign(cc, { status: 'pending', version: '—', lastSync: null, lastSeen: null, lastTest: null, logs: [], health: 0, configStatus: 'in progress', description: '', category: 'Sampledge product', secrets: Object.fromEntries(ENVS.map(([e]) => [e, { set: false, rotated: null, history: [] }])), envs: { production: emptyEnv(), staging: emptyEnv(), development: { redirects: ['http://localhost:3000/auth/callback'], signup: '', logout: 'http://localhost:3000/', origins: ['http://localhost:3000'], domains: ['localhost'] } }, api: { ...cc.api, base: '', webhook: '', webhookSecret: false } }); };
  let target = existing || null;
  let draft = target ? { ...target, conn: structuredClone(target.conn) } : { ...blank(), conn: newConn() };
  let step = startStep, env = startEnv, fresh = {}, testR = null;
  const mode = () => STATE.connMode;
  if (mode() === 'basic' && step === 4) STATE.connMode = 'advanced';
  const c = () => draft.conn;
  const visibleSteps = () => WSTEPS.map((n, i) => i).filter(i => !(mode() === 'basic' && i === 4));
  const head = () => `<div class="between" style="margin-bottom:14px;gap:10px"><div class="seg" style="margin:0">${[['basic', 'Basic'], ['advanced', 'Advanced'], ['developer', 'Developer']].map(x => `<button class="${mode() === x[0] ? 'on' : ''}" data-mode2="${x[0]}">${x[1]}</button>`).join('')}</div><span class="muted" style="font-size:12px">${{ basic: 'Fewest questions — safe defaults are filled in for you', advanced: 'All OIDC, OAuth, API, webhook, environment and security settings', developer: 'Everything + code for your stack + debug details' }[mode()]}</span></div>
    <div class="wz9">${visibleSteps().map(i => `<button class="wz-s ${i < step ? 'done' : i === step ? 'on' : ''}" data-go2="${i}" ${i > step && !target ? 'disabled' : ''}><span>${i < step ? ic('check') : visibleSteps().indexOf(i) + 1}</span><em>${WSTEPS[i]}</em></button>`).join('')}</div>`;
  const envTabs = () => mode() === 'basic' ? `<div class="muted" style="font-size:12.5px;margin-bottom:10px">Environment: <b>${ENVS.find(e => e[0] === env)[1]}</b> · switch to Advanced to set up staging and development</div>` : `<div class="seg" style="margin:0 0 12px">${ENVS.map(e => `<button class="${env === e[0] ? 'on' : ''}" data-env="${e[0]}">${e[1]}</button>`).join('')}</div>`;
  const cfgRow = (k, v, copy = true) => `<div class="cfg"><span>${k}</span><code>${esc(v)}</code>${copy ? `<button class="btn btn-plain btn-sm" data-cp="${esc(v)}" aria-label="Copy ${k}">${ic('copy')}</button>` : '<span></span>'}</div>`;
  const steps = [
    () => `${!existing ? `<div class="field" style="margin-top:0"><label>Start from</label><select class="inp" id="wFrom"><option value="">Register a completely new application</option>${APPS.filter(a => a.conn.status !== 'connected').map(a => `<option value="${a.id}" ${target?.id === a.id ? 'selected' : ''}>Existing: ${esc(a.name)} (${STATUS[a.conn.status][0]})</option>`).join('')}</select><div class="help">All Frequent Research apps are already in the registry — pick one to finish its setup, or register a new one.</div></div>` : ''}
      <div class="fgrid"><div class="field"><label>Application name <em>*</em></label><input class="inp" id="wN" value="${esc(draft.name)}" placeholder="e.g. SampNext" ${target ? 'disabled' : ''}></div>
      <div class="field"><label>Application URL <em>*</em></label><input class="inp" id="wU" value="${esc(draft.url)}" placeholder="https://sampnext.sampledge.com"><div class="help">The address people open. Return links are filled in from it.</div></div>
      <div class="field full"><label>Description</label><input class="inp" id="wD" value="${esc(c().description || '')}" placeholder="What the app does, in one line"></div>
      <div class="field"><label>Category</label><select class="inp" id="wCat">${CATEGORIES_APP.map(x => `<option ${c().category === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="field"><label>Environment to set up first</label><select class="inp" id="wEnv">${ENVS.map(e => `<option value="${e[0]}" ${env === e[0] ? 'selected' : ''}>${e[1]}</option>`).join('')}</select></div>
      <div class="field"><label>Application administrator</label><select class="inp" id="wAdm">${ADMINS.filter(x => x.status === 'active').map(x => `<option value="${x.id}" ${c().admin === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Status after activation</label><select class="inp" id="wSt"><option value="active" ${c().afterActivate !== 'inactive' ? 'selected' : ''}>Active — users can sign in</option><option value="inactive" ${c().afterActivate === 'inactive' ? 'selected' : ''}>Inactive — keep it off for now</option></select></div>
      <div class="field full"><label>Application type</label><div class="grid g2" style="gap:8px">${APP_TYPES.map(t => `<label class="opt wz-type ${c().type === t[0] ? 'sel' : ''}" style="align-items:flex-start;gap:10px;padding:12px"><input type="radio" name="wT" value="${t[0]}" ${c().type === t[0] ? 'checked' : ''} style="margin-top:3px">${ichip(t[3], 'acc', 'sm')}<span><b>${t[1]}</b><br><span class="muted" style="font-size:12px;font-weight:500">${t[2]}</span></span></label>`).join('')}</div></div>
      <div class="field full"><label>Logo (original file)</label><div class="flex">${appLogo(draft.name ? draft : { name: 'NEW' })}<label class="btn btn-ghost btn-sm" style="cursor:pointer">${ic('upload')}Upload SVG / PNG / WebP<input type="file" id="wL" accept="image/svg+xml,image/png,image/webp" hidden></label></div></div></div>`,
    () => `<p class="muted" style="font-size:13.5px;margin-bottom:10px">Not sure? Choose <b>OpenID Connect</b> — it is right for every app where people sign in.</p><div class="grid g2" style="gap:8px">${METHODS.map(x => `<label class="opt wz-type ${c().method === x[0] ? 'sel' : ''}" style="align-items:flex-start;gap:10px;padding:12px"><input type="radio" name="wM" value="${x[0]}" ${c().method === x[0] ? 'checked' : ''} style="margin-top:3px">${ichip(x[2], x[0] === 'oidc' ? 'acc' : 'muted', 'sm')}<span><b>${x[1]}</b> ${x[0] === 'oidc' ? '<span class="badge b-acc">recommended</span>' : ''}${x[5] ? '' : ' <span class="badge b-mute">no user login</span>'}<br><span style="font-size:12.5px;font-weight:500">${x[3]}</span><br><span class="muted" style="font-size:12px;font-weight:500">Use for: ${x[4]}</span></span></label>`).join('')}</div>`,
    () => { const pub = isPublic(c()), id = clientIdFor(draft, env), s = fresh[env], usesClient = ['oidc', 'oauth', 'custom', 'rest'].includes(c().method);
      const creds = usesClient ? `${pub ? `<div class="alert ok">${ic('check')}<div><b>No secret needed.</b> ${typeOf(c().type)[1]} apps use PKCE because they cannot hide a secret.</div></div>` : s ? `<div class="alert err">${ic('alert')}<div><b>Shown only once.</b> Copy it into the app’s <b>server</b> .env now. After you leave this step only a hash is kept.</div></div>` : c().secrets[env].set ? `<div class="alert info">${ic('lock')}<div>A secret already exists (rotated ${ago(c().secrets[env].rotated)}). It can’t be shown again — regenerate if it was lost.</div></div>` : `<div class="alert info">${ic('key')}<div>Click <b>Generate</b> to create a unique secret for ${esc(draft.name)} · ${env}. No two apps or environments share a secret.</div></div>`}
        ${cfgRow('Client ID', id)}
        ${pub ? '' : `<div class="cfg"><span>Client secret</span><code>${s ? esc(s) : c().secrets[env].set ? '•••••••••••• (hash only)' : 'not generated yet'}</code>${s ? `<button class="btn btn-plain btn-sm" data-cp="${s}" aria-label="Copy secret">${ic('copy')}</button>` : `<button class="btn btn-acc btn-sm" id="wGen">${ic('key')}${c().secrets[env].set ? 'Regenerate' : 'Generate'}</button>`}</div>`}` : '';
      const other = { saml: [['SP entity ID', ISSUER + '/saml/' + draft.id], ['ACS URL', ISSUER + '/saml/' + draft.id + '/acs'], ['IdP metadata', ISSUER + '/saml/metadata'], ['NameID format', 'emailAddress']], apikey: [['Header name', 'X-SampGuard-Key'], ['Key', 'generated on the API & server step, shown once']], jwt: [['Issuer', ISSUER], ['JWKS', EP.jwks], ['Audience', 'urn:sampguard:app:' + id], ['Algorithms', 'RS256, ES256']], webhook: [['Signature header', 'X-SampGuard-Signature'], ['Secret', 'generated on the API & server step, shown once']] }[c().method];
      return envTabs() + creds + (other ? other.map(x => cfgRow(x[0], x[1])).join('') : '') +
        (['oidc', 'oauth', 'custom'].includes(c().method) ? `<h4 class="ch">Filled in automatically from discovery</h4>${[['Issuer URL', ISSUER], ['Discovery URL', EP.discovery], ['Authorization endpoint', EP.auth], ['Token endpoint', EP.token], ['UserInfo endpoint', EP.userinfo], ['JWKS endpoint', EP.jwks], ['Logout endpoint', EP.logout], ['Supported scopes', SCOPES.join(' ')]].map(x => cfgRow(x[0], x[1])).join('')}` : '') +
        (usesClient && (mode() !== 'basic' || s) ? `<h4 class="ch">.env for ${env}</h4>${codeBlock(envFile(draft, env, s), 'wEnv')}<div class="flex mt8"><button class="btn btn-ghost btn-sm" id="wDl">${ic('download')}Download .env</button></div>` : '') +
        (mode() === 'developer' ? `<h4 class="ch">Code for ${typeOf(c().type)[1]}</h4>${codeBlock(SDK[SDK_FOR[c().type][0]][1](draft), 'wSdk')}` : ''); },
    () => { const e = c().envs[env]; const err = u => { const x = validateUrl(u, env); return x ? `<div class="err-msg">${esc(u)}: ${esc(x)}</div>` : ''; };
      return envTabs() + `<p class="muted" style="font-size:13.5px;margin-bottom:6px">SampGuard sends people back <b>only</b> to these exact addresses — this blocks fake look-alike sites (open redirects).${env !== 'development' ? ' https only, no wildcards (*).' : ' http://localhost is allowed here.'} Add one per line for several.</p>
      <div class="field"><label>Login redirect / callback URI(s)</label><textarea class="inp mono" id="uR" rows="2">${esc(e.redirects.join('\n'))}</textarea>${e.redirects.map(err).join('')}</div>
      <div class="fgrid"><div class="field"><label>Signup redirect URI</label><input class="inp mono" id="uS" value="${esc(e.signup)}">${e.signup ? err(e.signup) : ''}</div>
      <div class="field"><label>Logout / post-logout redirect URI</label><input class="inp mono" id="uL" value="${esc(e.logout)}">${e.logout ? err(e.logout) : ''}</div></div>
      ${mode() === 'basic' ? `<p class="help">Allowed origins and domains are set automatically from the app URL (${esc(e.domains.join(', ') || hostOf(draft.url))}).</p>` : `<div class="fgrid"><div class="field"><label>Allowed web origins (CORS)</label><textarea class="inp mono" id="uO" rows="2">${esc(e.origins.join('\n'))}</textarea></div><div class="field"><label>Allowed domains</label><textarea class="inp mono" id="uD" rows="2">${esc(e.domains.join('\n'))}</textarea><div class="help">Every URL above must be inside these domains.</div></div></div>
      <div class="fgrid"><div class="field"><label>Back-channel logout URL</label><input class="inp mono" id="uB" value="${esc(c().session.backchannel)}"></div><div class="field"><label>Single logout</label><div class="surf" style="margin-top:8px"><span>Sign out of this app when the user signs out anywhere</span>${sw(c().session.singleLogout, 'id="uSL"')}</div></div></div>`}`; },
    () => `${envTabs()}<div class="grid g2" style="gap:16px;align-items:start"><div class="card" style="padding:14px"><b>${ic('globe', 'vertical-align:-3px')} Public configuration</b><p class="help">Safe to keep in the app’s code.</p>
        <div class="field"><label>Base API URL</label><input class="inp mono" id="aB" value="${esc(c().api.base)}" placeholder="https://app.sampledge.com/api"></div>
        <div class="fgrid"><div class="field"><label>API version</label><input class="inp" id="aV" value="${esc(c().api.version)}"></div><div class="field"><label>Authentication type</label><select class="inp" id="aA">${[['oauth-cc', 'OAuth client credentials'], ['apikey', 'API key'], ['jwt', 'JWT'], ['none', 'None']].map(x => `<option value="${x[0]}" ${c().api.auth === x[0] ? 'selected' : ''}>${x[1]}</option>`).join('')}</select></div></div>
        <div class="field"><label>Token URL</label><input class="inp mono" value="${EP.token}" disabled></div><div class="field"><label>Authorization URL</label><input class="inp mono" value="${EP.auth}" disabled></div>
        <div class="fgrid"><div class="field"><label>Scope</label><input class="inp" id="aS" value="${esc(c().api.scope)}"></div><div class="field"><label>Required headers</label><input class="inp" id="aH" value="${esc(c().api.headers)}"></div></div>
        <div class="fgrid"><div class="field"><label>Request timeout (seconds)</label><input class="inp" type="number" min="1" max="60" id="aT" value="${c().api.timeout}"></div><div class="field"><label>Retry policy</label><div class="flex" style="gap:6px;flex-wrap:nowrap"><input class="inp" type="number" min="0" max="10" id="aR" value="${c().api.retries}" style="width:80px" aria-label="Retries"><select class="inp" id="aBo" aria-label="Back-off"><option value="exponential" ${c().api.backoff === 'exponential' ? 'selected' : ''}>exponential</option><option value="fixed" ${c().api.backoff === 'fixed' ? 'selected' : ''}>fixed</option></select></div></div></div>
        <div class="field"><label>Webhook URL</label><input class="inp mono" id="aW" value="${esc(c().api.webhook)}" placeholder="https://app.sampledge.com/hooks/sampguard"></div></div>
      <div class="card" style="padding:14px;border-color:color-mix(in srgb,var(--bad) 35%,var(--line))"><b>${ic('lock', 'vertical-align:-3px')} Confidential — server only</b><p class="help">Encrypted at rest. Shown once, then only a hash is kept.</p>
        ${cfgRow('Client ID', clientIdFor(draft, env))}
        <div class="cfg"><span>Client secret</span><code>${isPublic(c()) ? 'not used (PKCE)' : c().secrets[env].set ? '•••• (see Credentials step)' : 'not set'}</code><span></span></div>
        <div class="cfg"><span>API key</span><code>${fresh.apiKey ? esc(fresh.apiKey) : c().api.apiKey ? '•••• hash only' : 'not set'}</code><button class="btn btn-ghost btn-sm" id="gAK">${ic('key')}${c().api.apiKey ? 'Regenerate' : 'Generate'}</button></div>
        <div class="cfg"><span>Webhook secret</span><code>${fresh.webhook ? esc(fresh.webhook) : c().api.webhookSecret ? '•••• hash only' : 'not set'}</code><button class="btn btn-ghost btn-sm" id="gWS">${ic('key')}${c().api.webhookSecret ? 'Regenerate' : 'Generate'}</button></div>
        ${mode() === 'developer' ? `<h4 class="ch">Verify webhook signatures</h4>${codeBlock(SDK.webhook[1](draft), 'wWh')}` : ''}</div></div>`,
    () => { FIELDS.filter(f => f.status === 'active' && !['password', 'terms'].includes(f.key) && !c().mapping.some(x => x.central === f.key)).forEach(f => c().mapping.push({ central: f.key, label: f.label, app: f.key, share: false, mode: 'read', sensitive: f.sensitive, isNew: true }));
      return `<div class="between" style="margin-bottom:10px;gap:10px"><p class="muted" style="font-size:13.5px;flex:1">Choose which user details ${esc(draft.name || 'this app')} receives. Sensitive fields are never shared unless you turn them on, and users are asked for consent.</p><button class="btn btn-ghost btn-sm" id="mAuto">${ic('wand')}Auto-map</button></div>
      <div class="tbl"><table><thead><tr><th>Central field</th><th>Field name in the app</th><th>Share</th>${mode() === 'basic' ? '' : '<th>Access in app</th>'}</tr></thead><tbody>${c().mapping.map((x, i) => `<tr><td><b>${esc(x.label)}</b>${x.req ? ' <span class="badge b-mute">required</span>' : ''}${x.sensitive ? ' <span class="badge b-warn">sensitive · consent</span>' : ''}${x.isNew ? ' <span class="badge b-acc">new field</span>' : ''}</td><td><input class="inp mono" data-mapn="${i}" value="${esc(x.app)}" style="padding:6px 10px" aria-label="App field for ${esc(x.label)}" ${x.central === 'sub' ? 'disabled' : ''}></td><td>${x.req ? '<span class="badge b-ok">always</span>' : sw(x.share, `data-maps="${i}" aria-label="Share ${esc(x.label)}"`)}</td>${mode() === 'basic' ? '' : `<td><select class="inp" data-mapm="${i}" style="padding:6px 10px;font-size:12.5px" aria-label="Access for ${esc(x.label)}" ${x.central === 'sub' ? 'disabled' : ''}><option value="read" ${x.mode === 'read' ? 'selected' : ''}>Read-only</option><option value="edit" ${x.mode === 'edit' ? 'selected' : ''}>Editable (synced back)</option></select></td>`}</tr>`).join('')}</tbody></table></div>
      ${mode() === 'basic' ? '' : `<div class="fgrid mt12"><div class="field"><label>Duplicate accounts already in the app</label><select class="inp" id="mDup"><option value="verified-email" ${c().match === 'verified-email' ? 'selected' : ''}>Link to the user with the same verified email</option><option value="employee-id" ${c().match === 'employee-id' ? 'selected' : ''}>Link by employee / user ID</option><option value="manual" ${c().match === 'manual' ? 'selected' : ''}>Don’t link — send to admin review</option></select></div><div class="field"><label>If the app has no matching field</label><select class="inp" id="mMis"><option value="skip" ${c().missing === 'skip' ? 'selected' : ''}>Skip that field</option><option value="custom" ${c().missing === 'custom' ? 'selected' : ''}>Send it under “attributes”</option><option value="block" ${c().missing === 'block' ? 'selected' : ''}>Stop sync and alert an admin</option></select></div></div>`}
      <p class="help mt8">Fields added later in the sign-up form builder appear here marked “new field” — map them any time without rebuilding the integration. One central user ID is kept for every app.</p>`; },
    () => `<div class="field" style="margin-top:0"><label>Roles inside ${esc(draft.name || 'the app')} (comma separated)</label><input class="inp" id="rApp" value="${esc(c().appRoles.join(', '))}"><div class="help">Change this list and press Tab — the choices below update.</div></div>
      <div class="tbl mt12"><table><thead><tr><th>Central role</th><th>Becomes in ${esc(draft.name || 'the app')}</th></tr></thead><tbody>${CENTRAL_ROLES.map(r => `<tr><td><b>${esc(r)}</b></td><td><select class="inp" data-rm="${esc(r)}" style="padding:6px 10px;font-size:13px" aria-label="${esc(r)}"><option value="">No access</option>${c().appRoles.map(x => `<option ${c().roleMap[r] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>
      <div class="alert info mt12">${ic('lock')}<div>One login does <b>not</b> open every app. People see ${esc(draft.name || 'this app')} only if it is assigned to them (Client workspaces) and their role is mapped above. Roles arrive in the <code>app_roles</code> claim.</div></div>`,
    () => `${envTabs()}<div id="tBox">${testR ? testView(testR, mode() === 'developer') : `<div style="text-align:center;padding:26px">${ichip('activity', 'acc', 'lg')}<h3 class="mt12">Ready to test ${ENVS.find(e => e[0] === env)[1].toLowerCase()}</h3><p class="muted mt4" style="font-size:13px">13 checks: server, API, discovery, credentials, sign-in flow, tokens, user info, redirects, logout, field mapping, permissions and webhooks.</p></div>`}</div><div class="flex mt12" style="justify-content:center"><button class="btn btn-acc" id="tRun">${ic('play')}${testR ? 'Run again' : 'Run all checks'}</button></div>`,
    () => { const r = runChecks(draft, 'production'), ok = r.ok;
      return `<div class="tsum ${ok ? 'ok' : 'bad'}">${ichip(ok ? 'check2' : 'alert', ok ? 'ok' : 'bad', 'lg')}<div><b style="font-size:17px">${ok ? 'Ready to activate' : 'Activation blocked'}</b><div class="muted" style="font-size:12.5px">${ok ? 'All critical security checks passed for production.' : esc(r.summary) + ' — fix it first. Apps with failed critical checks are never activated.'}</div></div></div>
        ${ok ? '' : `<div class="flex mt8"><button class="btn btn-ghost btn-sm" data-goto="7">${ic('play')}See the failed checks</button></div>`}
        <div class="grid g2 mt12" style="gap:8px">${['Centralized login (SSO) turned on', 'User provisioning as configured', 'Role mapping applied', 'Only permitted profile fields synced', 'Connection activity recorded', 'Shown on the connected applications dashboard'].map(t => `<div class="flex glass" style="padding:9px 12px;gap:10px;flex-wrap:nowrap">${ichip(ok ? 'check' : 'circle', ok ? 'ok' : 'muted', 'sm')}<span style="font-size:13px">${t}</span></div>`).join('')}</div>`; },
  ];
  const read = w => {
    const q = s => $(s, w);
    if (step === 0) {
      if (!target) draft.name = q('#wN').value.trim(); draft.url = q('#wU').value.trim().replace(/\/+$/, '');
      c().description = q('#wD').value.trim(); c().category = q('#wCat').value; env = q('#wEnv').value; c().admin = q('#wAdm').value; c().afterActivate = q('#wSt').value;
      c().type = $('input[name="wT"]:checked', w)?.value || c().type;
    }
    if (step === 1) c().method = $('input[name="wM"]:checked', w)?.value || c().method;
    if (step === 3) { const e = c().envs[env]; e.redirects = q('#uR').value.split('\n').map(s => s.trim()).filter(Boolean); e.signup = q('#uS').value.trim(); e.logout = q('#uL').value.trim(); if (q('#uO')) { e.origins = q('#uO').value.split('\n').map(s => s.trim()).filter(Boolean); e.domains = q('#uD').value.split('\n').map(s => s.trim()).filter(Boolean); c().session.backchannel = q('#uB').value.trim(); c().session.singleLogout = q('#uSL').classList.contains('on'); } else if (!e.domains.length && e.redirects[0]) { e.domains = [hostOf(e.redirects[0])]; e.origins = [new URL(e.redirects[0]).origin]; } }
    if (step === 4) Object.assign(c().api, { base: q('#aB').value.trim(), version: q('#aV').value.trim(), auth: q('#aA').value, scope: q('#aS').value.trim(), headers: q('#aH').value.trim(), timeout: Math.min(60, Math.max(1, +q('#aT').value || 10)), retries: Math.min(10, Math.max(0, +q('#aR').value || 0)), backoff: q('#aBo').value, webhook: q('#aW').value.trim() });
    if (step === 5) { $$('[data-mapn]', w).forEach(i => { const x = c().mapping[+i.dataset.mapn]; x.app = i.value.trim() || x.central; }); $$('[data-mapm]', w).forEach(s => c().mapping[+s.dataset.mapm].mode = s.value); if (q('#mDup')) { c().match = q('#mDup').value; c().missing = q('#mMis').value; } }
    if (step === 6) { c().appRoles = q('#rApp').value.split(',').map(s => s.trim()).filter(Boolean); $$('[data-rm]', w).forEach(s => { c().roleMap[s.dataset.rm] = s.value; }); }
  };
  const check = () => {
    if (step === 0) {
      if (draft.name.length < 2) return 'Enter the application name.';
      if (validateUrl(draft.url, 'production')) return 'Application URL: ' + validateUrl(draft.url, 'production') + '.';
      if (!target && APPS.some(x => x.name.toLowerCase() === draft.name.toLowerCase())) return 'This application is already registered — choose it under “Start from”.';
    }
    if (step === 3) { const e = c().envs[env]; if (methodOf(c().method)[5] && !e.redirects.length) return 'Add at least one login callback URI.'; const bad = [...e.redirects, e.signup, e.logout].filter(Boolean).map(u => [u, validateUrl(u, env)]).find(x => x[1]); if (bad) return `${bad[0]} — ${bad[1]}.`; }
    if (step === 4 && c().api.base && validateUrl(c().api.base, env)) return 'Base API URL: ' + validateUrl(c().api.base, env) + '.';
    if (step === 4 && c().api.webhook && validateUrl(c().api.webhook, env)) return 'Webhook URL: ' + validateUrl(c().api.webhook, env) + '.';
    if (step === 6 && !Object.values(c().roleMap).some(Boolean)) return 'Map at least one central role so someone can use the app.';
    return null;
  };
  const fillFromUrl = () => {
    const base = draft.url.replace(/\/+$/, ''), host = hostOf(base); if (!host) return;
    const p = c().envs.production; if (!p.redirects.length) Object.assign(p, { redirects: [base + '/auth/callback'], signup: base + '/auth/signup-complete', logout: base + '/', origins: [base], domains: [host] });
    const s = c().envs.staging; if (!s.redirects.length) Object.assign(s, { redirects: [`https://staging-${host}/auth/callback`], signup: `https://staging-${host}/auth/signup-complete`, logout: `https://staging-${host}/`, origins: [`https://staging-${host}`], domains: ['staging-' + host] });
    if (!c().api.base) c().api.base = base + '/api';
    if (!target) c().session.backchannel = base + '/auth/backchannel-logout';
    if (!draft.id) { let id = draft.name.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'app'; while (APPS.some(x => x.id === id)) id += '2'; draft.id = id; }
  };
  const commit = () => {
    if (!target) { target = { ...draft }; APPS.push(target); FORMS.forEach(f => { if (target.cats.includes(f.audience) && !f.apps.includes(target.id)) f.apps.push(target.id); }); audit('app.registered', draft.name); log(target, 'info', 'config', `Registered by ${viewer().name}`); }
    else { Object.assign(target, { url: draft.url, tagline: draft.conn.description || target.tagline }); if (draft.customLogo) target.customLogo = draft.customLogo; target.conn = draft.conn; }
    draft = target;
    if (target.conn.status === 'pending') target.conn.status = 'testing';
  };
  let ref;
  const nav = () => { const vs = visibleSteps(), i = vs.indexOf(step); return [vs[i - 1], vs[i + 1]]; };
  const draw = w => {
    $('.mb', w).innerHTML = head() + `<div class="wbody">${steps[step]()}</div>`;
    const [prev] = nav();
    const blocked = step === 8 && !runChecks(draft, 'production').ok;
    $('.mf', w).innerHTML = `${prev != null ? `<button class="btn btn-plain" data-w="back">Back</button>` : ''}${target && step < 8 ? `<button class="btn btn-ghost" data-w="save">Save & close</button>` : ''}${step === 8 ? `<button class="btn btn-acc" data-w="activate" ${blocked ? 'disabled title="Critical checks must pass first"' : ''}>${ic('check')}Activate application</button>` : `<button class="btn btn-acc" data-w="next">${step === 7 && !testR ? 'Skip to activation' : 'Next'} ${ic('arrow')}</button>`}`;
    wire(w);
  };
  const go2 = (w, to) => {
    read(w); const err = to > step ? check() : null; if (err) return toast('Please check this step', err, 'hourglass');
    if (step === 0) fillFromUrl();
    if (to === 2 || (to > 2 && !target)) { if (!target || !APPS.includes(target)) commit(); }
    if (step === 2 && to !== 2) fresh[env] = null;
    step = to; draw(w); $('.mb', w).scrollTop = 0;
  };
  const wire = w => {
    wireCopy(w); wireCp(w);
    $$('[data-mode2]', w).forEach(b => b.onclick = () => { read(w); STATE.connMode = b.dataset.mode2; if (mode() === 'basic' && step === 4) step = 5; if (mode() === 'basic') env = 'production'; draw(w); });
    $$('[data-go2]', w).forEach(b => b.onclick = () => go2(w, +b.dataset.go2));
    $$('[data-goto]', w).forEach(b => b.onclick = () => { step = +b.dataset.goto; draw(w); });
    $$('[data-env]', w).forEach(b => b.onclick = () => { read(w); if (step === 2) fresh[env] = null; env = b.dataset.env; testR = null; draw(w); });
    $$('input[name="wT"],input[name="wM"]', w).forEach(r => r.onchange = () => $$('.wz-type', w).forEach(l => { const inp = $('input', l); if (inp.name === r.name) l.classList.toggle('sel', inp.checked); }));
    $('#wFrom', w)?.addEventListener('change', e => { const a = appById(e.target.value); target = a || null; draft = a ? { ...a, conn: structuredClone(a.conn) } : { ...blank(), conn: newConn() }; draw(w); });
    $('#wL', w)?.addEventListener('change', e => { const f = e.target.files[0]; if (!f) return; if (f.size > 300000) return toast('Logo too large', 'Max 300 KB.', 'hourglass'); const r = new FileReader(); r.onload = () => { read(w); draft.customLogo = r.result; draw(w); }; r.readAsDataURL(f); });
    $('#wGen', w)?.addEventListener('click', () => { const s = genSecret(); fresh[env] = s; const sec = c().secrets[env]; sec.set = true; sec.rotated = now(); sec.history.unshift({ at: now(), by: viewer().name, what: sec.history.length ? 'regenerated' : 'created' }); audit('client.secret_created', `${draft.name} (${env})`); draw(w); });
    $('#wDl', w)?.addEventListener('click', () => download(`${clientIdFor(draft, env)}.env`, envFile(draft, env, fresh[env]), 'text/plain'));
    $('#gAK', w)?.addEventListener('click', () => { read(w); fresh.apiKey = genSecret('sgk_'); c().api.apiKey = true; draw(w); toast('API key created', 'Shown once — copy it now.', 'key'); });
    $('#gWS', w)?.addEventListener('click', () => { read(w); fresh.webhook = genSecret('whsec_'); c().api.webhookSecret = true; draw(w); toast('Webhook secret created', 'Shown once — copy it now.', 'key'); });
    $$('[data-maps]', w).forEach(b => b.onclick = () => { read(w); const x = c().mapping[+b.dataset.maps]; if (!x.share && x.sensitive) toast('Sensitive field', 'Users will be asked for consent before this is shared.', 'shield'); x.share = !x.share; x.isNew = false; draw(w); });
    $('#mAuto', w)?.addEventListener('click', () => { read(w); c().mapping.forEach(x => { if (!x.sensitive && ['first_name', 'last_name', 'email', 'phone', 'company', 'country', 'industry', 'job_title', 'sub'].includes(x.central)) { x.share = true; x.isNew = false; } }); draw(w); toast('Auto-mapped', 'Matching standard fields are shared. Sensitive fields stay off.', 'wand'); });
    $('#rApp', w)?.addEventListener('change', () => { read(w); draw(w); });
    $('#uSL', w)?.addEventListener('click', e => e.currentTarget.classList.toggle('on'));
    $('#tRun', w)?.addEventListener('click', async () => { read(w); $('#tBox', w).innerHTML = `<div style="text-align:center;padding:26px">${ichip('activity', 'acc', 'lg')}<h3 class="mt12">Running checks…</h3></div>`; await sleep(800); testR = runChecks(draft, env); target.conn.lastTest = { at: now(), ok: testR.ok }; target.conn.configStatus = testR.ok ? 'complete' : 'needs attention'; log(target, testR.ok ? 'info' : 'error', 'config', `Connection test (${env}): ${testR.summary}`, env); audit('connect.tested', `${draft.name}: ${testR.summary}`, testR.ok ? 'success' : 'failure'); draw(w); });
    $$('[data-fixstep]', w).forEach(b => b.onclick = () => { step = +b.dataset.fixstep; if (mode() === 'basic' && step === 4) STATE.connMode = 'advanced'; testR = null; draw(w); });
    const B = k => $(`[data-w="${k}"]`, $('.mf', w));
    B('back')?.addEventListener('click', () => { read(w); if (step === 2) fresh[env] = null; step = nav()[0]; draw(w); });
    B('next')?.addEventListener('click', () => go2(w, nav()[1]));
    B('save')?.addEventListener('click', () => { read(w); const err = check(); if (err) return toast('Please check this step', err, 'hourglass'); commit(); audit('app.connection_updated', draft.name); log(target, 'info', 'config', `Configuration saved by ${viewer().name}`); ref.close(); renderConsole(); toast('Saved', `${draft.name} configuration updated.`, 'check'); });
    B('activate')?.addEventListener('click', () => { commit(); ref.close(); if (target.conn.afterActivate === 'inactive') { target.conn.status = 'inactive'; target.conn.configStatus = 'complete'; log(target, 'info', 'config', 'Configured and tested — left inactive as chosen'); renderConsole(); return toast('Saved as inactive', 'Activate it any time from the list.', 'check'); } activate(target); });
  };
  ref = modal(existing ? `${esc(existing.name)} · connection setup` : 'Connect application', '', [['', 'btn-plain', () => {}]], { wide: true, onOpen: w => { $('.modal', w).classList.add('xwide'); draw(w); } });
}
