# Developer Guide — SampGuard

Version 0.3 · 3 Dec 2026 · For: SampGuard core developers **and** developers connecting Samp* apps.

> Status: v0.1 is implemented (see [Implementation Status](10-implementation-status.md)). Some features referenced below (SDKs, more login methods) are planned and marked as such.

**Contents**
1. Prerequisites
2. Local setup
3. Project structure
4. Configuration & environment variables
5. Architecture in 5 minutes
6. Adding an Admin API resource (express-web-tools)
7. Adding a new login method (connector)
8. Events (NATS) and webhooks
9. Connecting an application to SampGuard
10. Testing
11. Git workflow, commits & PRs
12. Deployment (Docker Compose)
13. Troubleshooting
14. Glossary

---

## 1. Prerequisites

| Tool | Version |
|---|---|
| Node.js | 24.x (use `nvm use`) |
| npm | 10+ |
| Docker + Docker Compose | latest stable |
| Git | 2.40+ |
| Editor | VS Code with ESLint, Prettier, Mermaid preview |

## 2. Local setup (Docker Compose)

Everything runs in Docker Compose — including development. Rules (see [ADR 0001](adr/0001-docker-compose-topology.md)):

- Only the **gateway** service `sampguard` is reachable from outside, through the external network **`publicweb`**.
- **No service publishes a port.** All services talk over the project network **`sampguard`**.
- TLS is handled by the reverse proxy on `publicweb` — not by this project.
- The build stage (`development` / `production`) comes from `APP_ENV` in `.env`.

### 2.1 One-time machine prerequisite

The `publicweb` network and a reverse proxy on it are managed **outside** this project. On servers they already exist. On a developer laptop, ask DevOps for the team's local proxy setup, or make sure that:
- a Docker network named `publicweb` exists, and
- a reverse proxy attached to it forwards your local hostname (e.g. `sampguard.localhost`) to `http://sampguard:8080`.

### 2.2 Start the stack

```bash
git clone https://github.com/kunalsharma-ai/SampGuard.git
cd SampGuard
cp .env.example .env
```

Edit `.env`:

```dotenv
APP_ENV=development                              # or production
COMPOSE_FILE=compose.yaml:compose.dev.yaml       # development only: live reload (source mounts)
PUBLIC_URL=https://sampguard.localhost           # the URL your reverse proxy serves
BOOTSTRAP_ADMIN_EMAIL=you@example.com            # first super admin (created once)
BOOTSTRAP_ADMIN_PASSWORD=<10+ characters>        # remove after first sign-in
# fill every "change-me" value (openssl rand -base64 32)
```

```bash
docker compose up -d --build     # build + start all services
docker compose ps                # all services should become "healthy"
docker compose logs -f server    # follow server logs
```

Open `PUBLIC_URL` in the browser (through the reverse proxy).

| What | URL |
|---|---|
| Super Workspace / login | `${PUBLIC_URL}/` |
| Admin Console | `${PUBLIC_URL}/admin/` |
| OIDC discovery | `${PUBLIC_URL}/oidc/.well-known/openid-configuration` |
| Admin API docs (OpenAPI) | `${PUBLIC_URL}/api/v1/docs` |
| Gateway health | `${PUBLIC_URL}/gateway-health` |

### 2.3 Everyday commands

```bash
docker compose exec server npm test              # run server tests inside the container
docker compose exec server sh                    # shell in the server container
docker compose exec mongo mongosh -u "$MONGO_ROOT_USERNAME" -p --authenticationDatabase admin
docker compose exec redis redis-cli ping
docker compose restart server
docker compose down                              # stop (data volumes kept)
docker compose down -v                           # stop AND delete data volumes (careful)
```

No ports are published, so tools like MongoDB Compass cannot connect from the host. Use `docker compose exec …`, or a temporary local-only override file that is **never committed**.

## 3. Project structure

```
server/
  src/
    app.ts                  Express app (helmet, cors, pino-http, routes)
    server.ts               boot: load config → connect Mongo/Redis/NATS → listen
    config/                 zod-validated config (only place that reads process.env)
    oidc/                   oidc-provider setup: clients, claims, adapters, interactions
    connectors/             login methods (password, otp, google, microsoft, saml, ldap…)
      types.ts              AuthConnector interface
      registry.ts           enables/disables connectors per global/workspace/app policy
    modules/
      users/  workspaces/  applications/  entitlements/
      registrations/  sessions/  audit/  templates/  settings/
        model.ts  service.ts  controller.ts  routes.ts  schemas.ts
    events/                 NATS publisher/subscribers, webhook dispatcher
    middleware/             auth guards, rate limiting, error handler, request id
    lib/                    crypto (argon2, AES-GCM), mailer, captcha, utils
  test/                     vitest unit + supertest integration
console/                    React + Vite admin console
workspace/                  React + Vite end-user portal (+ login/consent screens)
sdk/node/                   @sampledge/sampguard-express
sdk/react/                  @sampledge/sampguard-react
deploy/
  gateway/nginx.conf        gateway routing (/api /oidc /saml /scim → server, /admin/ → console, / → workspace)
  gateway/proxy-headers.conf
  mongo/ensure-app-user.js  creates the least-privilege app DB user, or syncs its password from .env (service mongo-init, every start)
compose.yaml                all services (no ports, sampguard + publicweb networks)
compose.dev.yaml            development overlay: source bind-mounts for live reload
.env.example                every variable Compose needs (placeholders only)
server/Dockerfile           multi-stage: deps → development | build → production
console/Dockerfile          multi-stage; production = static files on nginx-unprivileged
workspace/Dockerfile        multi-stage; production = static files on nginx-unprivileged
docs/                       all documentation (this file)
```

## 4. Configuration & environment variables

There is **one `.env` file at the repository root**, read by Docker Compose (template: `.env.example`). Compose passes only what each service needs; for example, the server never receives the MongoDB root password.

| Variable | Used by | Notes |
|---|---|---|
| `APP_ENV` | Compose → build target, `NODE_ENV` | `development` or `production` |
| `COMPOSE_FILE` | Compose | Development: `compose.yaml:compose.dev.yaml` (live reload). Leave unset in production |
| `PUBLIC_URL` | server | Public HTTPS URL from the reverse proxy, no trailing slash. Issuer = `${PUBLIC_URL}/oidc` |
| `MONGO_ROOT_USERNAME` / `MONGO_ROOT_PASSWORD` | mongo, mongo-init | Admin account, used only for initialisation, user sync and health checks. Set before the first start — changing it later does not change the existing root password |
| `MONGO_APP_DB` / `MONGO_APP_USER` / `MONGO_APP_PASSWORD` | mongo, server | Least-privilege app user (created / password synced by `mongo-init` on every start). Use URL-safe characters in the password: letters, digits, `- _ . ~` |
| `REDIS_PASSWORD` | redis, server | |
| `NATS_TOKEN` | nats, server | |
| `MASTER_KEY` | server | 32-byte base64. Encrypts integration secrets stored in MongoDB |
| `COOKIE_SECRETS` | server | Comma-separated; prepend a new value to rotate |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | server | Transactional email |
| `CAPTCHA_SECRET` | server | Turnstile / reCAPTCHA |
| `LOG_LEVEL` | server | `info` by default |
| `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` | server | Creates the first super admin on start-up if none exists. Remove the password after first sign-in |

Compose builds these server variables itself: `ISSUER_URL`, `MONGODB_URI` (with `replicaSet=rs0`), `REDIS_URL`, `NATS_URL`, `PORT=4000`, `TRUST_PROXY=2` (outer reverse proxy + gateway). Missing required values stop `docker compose up` with a clear error.

Inside the server, all config is validated with `zod` at boot (`server/src/config/index.ts`); the server refuses to start with invalid values.

Social and enterprise connection secrets (Google, Microsoft, SAML, LDAP) are **not** env vars — they are configured in the Admin Console and stored encrypted in MongoDB.

**Frontends get no build-time configuration or secrets.** Console and Workspace are served from the same origin as the API, so they call relative paths (`/api/v1/...`, `/oidc/...`) and load public runtime settings from `GET /api/v1/public-config`. Never put secrets in `VITE_*` variables — they are bundled into the browser. Console must be built with Vite `base: '/admin/'`.

## 5. Architecture in 5 minutes

```
App (SampForce) ──/authorize──▶ SampGuard (oidc-provider)
                                   │  no session → interaction (login UI in workspace/)
                                   │     └─ Passport connector authenticates user
                                   │  MFA policy → step-up if needed
                                   │  Entitlement check (workspace × app × role)
                                   ◀── code ──┘
App ──/token (code + PKCE)──▶ SampGuard ──▶ id_token + access_token (JWT) + refresh_token
App verifies JWT with JWKS (cached) ──▶ user signed in, roles from `app_roles` claim
```

Key ideas:
- **`oidc-provider` owns the protocol** (`/authorize`, `/token`, `/jwks`, `/session/end`, introspection, revocation). We do not write these endpoints.
- **Passport strategies do the "who are you" step** inside the oidc-provider *interaction* routes.
- **Entitlements decide "may you use this app"**; checked before a code is issued and put into token claims.
- **Events** (user disabled, entitlement changed, session revoked) go to NATS; external apps get signed webhooks.

Full flows: [Sequence Diagrams](05-sequence-diagrams.md).

## 6. Adding an Admin API resource (express-web-tools)

Use `express-web-tools` (pinned `1.0.24`) for plain CRUD resources (applications, workspaces, registrations). Real examples: `server/src/models/application.ts` and `server/src/modules/admin/applications.ts`.

Rules (see Recommendations R-21):
- Always go through `crudFor()` in `server/src/lib/crud.ts`: it creates a **new `CrudController` per request** (the library keeps the request on the instance).
- Declare the audit fields from `models/common.ts` in every schema, and pass `crudConfig`.
- Do not use the library's `Token`/bcrypt helpers or `CrudRoutes`.

```ts
// server/src/models/email-template.ts
import mongoose, { Schema, type InferSchemaType, type Types } from 'mongoose';
import { MongooseModel } from 'express-web-tools';
import { auditFields, crudConfig } from './common.js';

const schema = new Schema({
  key: { type: String, required: true },
  subject: { type: String, required: true },
  html: { type: String, required: true },
  ...auditFields,
});
export type EmailTemplateFields = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const EmailTemplate = new MongooseModel('email_templates', schema, [[{ key: 1 }, { unique: true }]], null, crudConfig)
  .model() as unknown as mongoose.Model<EmailTemplateFields>;
```

```ts
// server/src/modules/admin/email-templates.ts
import { Router, type Request } from 'express';
import { z } from 'zod';
import { handle, ok, parse } from '../../lib/http.js';
import { crudFor } from '../../lib/crud.js';
import { audit } from '../../lib/audit.js';
import { requireAdmin } from '../../middleware/require-token.js';
import { EmailTemplate, type EmailTemplateFields } from '../../models/email-template.js';

const createSchema = z.object({ key: z.string().min(2).max(60), subject: z.string().min(1).max(200), html: z.string().min(1).max(50_000) });

export function emailTemplatesRouter() {
  const router = Router();
  const actor = (req: Request) => String(req.auth!.user._id);

  router.get('/', requireAdmin('read_only'), handle(async (req, res) => {
    ok(res, await crudFor<EmailTemplateFields>(EmailTemplate, req, actor(req)).list({}, null, { key: 1 }));
  }));

  router.post('/', requireAdmin('security_admin'), handle(async (req, res) => {
    const input = parse(createSchema, req.body);
    const doc = await crudFor<EmailTemplateFields>(EmailTemplate, req, actor(req)).create(input);
    await audit({ action: 'email_template.created', actorId: actor(req), targetType: 'email_template', targetId: String(doc._id), req });
    ok(res, doc, undefined, 201);
  }));

  return router;
}
// mount in app.ts: api.use('/admin/email-templates', emailTemplatesRouter());
```

Checklist for every new resource:
- [ ] `zod` schemas for create/update
- [ ] `requireAdmin('<minimum role>')` on every route
- [ ] audit event on create/update/delete
- [ ] indexes for unique fields and common filters
- [ ] tests and an entry in [Implementation Status §4](10-implementation-status.md#4-api-reference-v1)

## 7. Adding a new login method (connector)

Every login method implements one interface, so core flows never change.

```ts
// server/src/connectors/types.ts
export interface AuthConnector {
  id: string;                         // 'password' | 'google' | 'saml' | 'ldap' | ...
  type: 'credentials' | 'redirect';   // form-based vs redirect-based
  configSchema: ZodSchema;            // validated when admin saves settings
  passportStrategy(config: unknown, ctx: ConnectorContext): passport.Strategy;
  toProfile(raw: unknown): NormalisedProfile; // { email, emailVerified, name, externalId, groups }
}
```

Steps:
1. Create `server/src/connectors/<id>/index.ts` implementing `AuthConnector` (wrap the Passport strategy).
2. Register it in `connectors/registry.ts`.
3. Add its settings form to the Console (`console/src/features/login-methods/<id>.tsx`) driven by `configSchema`.
4. Map external profile → local user (link by verified email or JIT create).
5. Tests: success, failure, disabled-by-policy, account-linking.
6. Docs: update FRD status and this guide.

Recommended libraries per method:

| Method | Library |
|---|---|
| Email + password | `passport-local` + `argon2` |
| Google / Microsoft / generic OIDC | `openid-client` (Passport strategy included) |
| SAML (inbound) | `@node-saml/passport-saml` |
| LDAP / AD | `passport-ldapauth` (built on `ldapts`) or direct `ldapts` |
| Email OTP / magic link | custom connector + Redis (TTL, attempt counter) |
| Passkeys | `@simplewebauthn/server` |
| TOTP (MFA) | `otplib` |

## 8. Events (NATS) and webhooks

Subjects (JetStream stream `SAMPGUARD`):

| Subject | Payload (minimal) |
|---|---|
| `sampguard.user.created` | `{ userId, workspaceId, email }` |
| `sampguard.user.updated` | `{ userId, changed: [...] }` |
| `sampguard.user.disabled` | `{ userId, reason }` |
| `sampguard.entitlement.granted` / `.revoked` | `{ workspaceId, appId, userId?, roles }` |
| `sampguard.session.revoked` | `{ userId, sessionIds }` |
| `sampguard.registration.approved` | `{ registrationId, workspaceId }` |

Rules: publish **after** the DB transaction commits; payloads contain IDs, not secrets or full PII; consumers must be idempotent (use `eventId`).

External apps receive the same events as **webhooks**: `POST` JSON, header `X-SampGuard-Signature: sha256=<HMAC>`, `X-SampGuard-Event`, `X-SampGuard-Delivery`; retried with exponential backoff for 24 h.

## 9. Connecting an application to SampGuard

SampGuard is standard OpenID Connect, so any certified OIDC library works. The `@sampledge/sampguard-*` SDKs are planned for M4; until then use `openid-client` (Node), `passport-openidconnect`, or `oidc-client-ts` (browser).

1. Admin Console → **Applications** → open the app (or **+ Add Application**) → set its redirect URI, e.g. `https://sampforce.sampledge.com/auth/callback` → **Generate secret** (web apps) → status **active**.
2. Give workspaces access: **Workspaces → (company) → Grant access** (choose the app and a role).
3. Configure the app:

```dotenv
SAMPGUARD_ISSUER=https://accounts.sampledge.com/oidc
SAMPGUARD_CLIENT_ID=sampforce
SAMPGUARD_CLIENT_SECRET=<shown once in the console>
SAMPGUARD_SCOPE=openid profile email entitlements access
```

4. Express example with `openid-client` (v6):

```ts
import * as oidc from 'openid-client';

const config = await oidc.discovery(new URL(process.env.SAMPGUARD_ISSUER!), process.env.SAMPGUARD_CLIENT_ID!, process.env.SAMPGUARD_CLIENT_SECRET!);

app.get('/auth/login', async (req, res) => {
  const code_verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  req.session.oidc = { code_verifier, state };
  const url = oidc.buildAuthorizationUrl(config, {
    redirect_uri: 'https://sampforce.sampledge.com/auth/callback',
    scope: process.env.SAMPGUARD_SCOPE!,
    code_challenge: await oidc.calculatePKCECodeChallenge(code_verifier),
    code_challenge_method: 'S256',
    state,
  });
  res.redirect(url.href);
});

app.get('/auth/callback', async (req, res) => {
  const { code_verifier, state } = req.session.oidc;
  const tokens = await oidc.authorizationCodeGrant(config, new URL(req.originalUrl, 'https://sampforce.sampledge.com'), {
    pkceCodeVerifier: code_verifier,
    expectedState: state,
  });
  const claims = tokens.claims(); // sub, email, name, workspace_id, workspace_role, app_roles
  req.session.user = { id: claims.sub, email: claims.email, roles: claims.app_roles };
  req.session.refreshToken = tokens.refresh_token;
  res.redirect('/');
});
```

5. **PKCE is mandatory** for every client, confidential ones included.
6. Token claims: ID token has `sub`, `email`, `email_verified`, `name`, `workspace_id`, `workspace_role`, `app_roles`. The access token is a JWT (`typ: at+jwt`) with `aud = urn:sampguard:app:<clientId>`, `scope` containing `access`, plus `workspace_id` and `app_roles`.
7. Protect your APIs by verifying the access token with `jose`:

```ts
import { createRemoteJWKSet, jwtVerify } from 'jose';
const JWKS = createRemoteJWKSet(new URL(`${process.env.SAMPGUARD_ISSUER}/jwks`));
const { payload } = await jwtVerify(token, JWKS, {
  issuer: process.env.SAMPGUARD_ISSUER,
  audience: `urn:sampguard:app:${process.env.SAMPGUARD_CLIENT_ID}`,
  typ: 'at+jwt',
});
```

8. Access tokens live 10 minutes; refresh with the refresh token (it rotates — always store the new one). If the user is disabled or loses access to the app, the refresh fails with `invalid_grant`: sign the user out.
9. Logout: redirect to `${ISSUER}/session/end?id_token_hint=…&post_logout_redirect_uri=…` (the URI must be registered on the app).
10. Internal apps can subscribe to NATS subjects `sampguard.user.disabled`, `sampguard.entitlement.revoked` and `sampguard.session.revoked` to react instantly.

## 10. Testing

| Level | Tool | What |
|---|---|---|
| Unit | Vitest | services, connectors, crypto helpers |
| Integration | Vitest + Supertest + MongoDB/Redis test containers | API routes, permission checks |
| E2E | Playwright | every flow in [Sequence Diagrams](05-sequence-diagrams.md) |
| Protocol | OpenID Foundation conformance suite (Docker) | OIDC OP profiles in CI |
| Security | `npm audit`, SAST, container scan | every PR |

```bash
npm test             # unit + integration
npm run test:e2e     # Playwright (needs the stack running: docker compose up -d)
npm run coverage     # target ≥ 80% on server/src/oidc and connectors
```

## 11. Git workflow, commits & PRs

- Branches: `feat/<short-name>`, `fix/<short-name>`, `docs/<short-name>`, `chore/<short-name>`. No direct commits to `main`.
- Conventional Commits with requirement IDs: `feat(registrations): approval queue (FR-REG-05)`.
- PR template must include: what/why, FR/NFR IDs, screenshots for UI, tests run, security impact, new dependencies (name, version, reason, size).
- At least 1 reviewer; **2 reviewers** for anything under `server/src/oidc`, `connectors`, `lib/crypto`, or cookie/CORS config.
- Squash-merge; delete branch after merge.

## 12. Deployment

Deployment uses the same `compose.yaml` as development, with `APP_ENV=production` and **no** `COMPOSE_FILE` overlay. Full rationale: [ADR 0001](adr/0001-docker-compose-topology.md).

### 12.1 Topology

```mermaid
flowchart LR
  RP[Reverse proxy on publicweb<br/>TLS, managed externally] -->|HTTP :8080| GW[sampguard<br/>nginx gateway]
  GW -->|/api /oidc /saml /scim| S[server]
  GW -->|/admin/| C[console]
  GW -->|/| W[workspace]
  S --> M[(mongo)] & R[(redis)] & N[(nats)]
```

| Rule | How it is enforced |
|---|---|
| Only the gateway is externally reachable | Only service `sampguard` joins `publicweb` |
| No published ports | No `ports:` anywhere |
| Internal project network | `networks.sampguard.name: sampguard` |
| `publicweb` managed externally | `external: true`, no fallback |
| No SSL in this project | Gateway listens on HTTP `:8080`; reverse proxy terminates TLS |
| Gateway named after project | Service `sampguard` |
| No container names | No `container_name:` anywhere |
| Multi-stage images, stage from `.env` | `build.target: ${APP_ENV:-production}` |

### 12.2 Reverse proxy (managed externally) — what it must do

- Forward the SampGuard hostname (e.g. `accounts.sampledge.com`) to `http://sampguard:8080` on the `publicweb` network.
- Send `X-Forwarded-For`, `X-Forwarded-Proto: https` and `X-Forwarded-Host`. The gateway passes them on; the server trusts 2 proxy hops (`TRUST_PROXY=2`) so cookies are `Secure` and the issuer URL is correct.
- Allow WebSocket upgrade (only needed in development for Vite live reload).

### 12.3 Release steps

```bash
git pull
docker compose build                 # production stage (APP_ENV=production)
docker compose up -d                 # recreates changed services only
docker compose ps                    # wait for "healthy"
curl -fsS "$PUBLIC_URL/gateway-health" && curl -fsS "$PUBLIC_URL/oidc/.well-known/openid-configuration" > /dev/null
```

Recommended: build images in CI, tag with the git SHA, push to a private registry, and deploy with `image:` tags instead of building on the server.

### 12.4 Images

| Service | Development stage | Production stage |
|---|---|---|
| server | Node 24 alpine, all deps, `npm run dev` (watch) | Node 24 alpine, compiled `dist/`, production deps only, non-root (uid 1000) |
| console | Vite dev server on :8080 | static build on `nginx-unprivileged` :8080 under `/admin/` |
| workspace | Vite dev server on :8080 | static build on `nginx-unprivileged` :8080 under `/` |
| sampguard (gateway) | `nginx-unprivileged`, read-only filesystem | same |
| mongo | `mongo:8.0`, single-node replica set `rs0`, auth + keyfile | same (use managed/multi-node MongoDB for HA) |
| redis | `redis:7.4-alpine`, password, AOF persistence | same |
| nats | `nats:2.11-alpine`, JetStream, token auth | same |

All services: `restart: unless-stopped`, `no-new-privileges`, log rotation (10 MB × 5). App services also drop all Linux capabilities.

### 12.5 Backups and rollback

- **Backups:** `docker compose exec mongo mongodump --archive --gzip -u … --authenticationDatabase admin > backup.gz` on a schedule; copy off the server, encrypted. Volumes: `mongo-data`, `mongo-config` (holds the replica-set keyfile), `redis-data`, `nats-data`.
- **Rollback:** check out (or pull the image of) the previous release and `docker compose up -d`. Database changes must stay backward compatible for one release.
- **Key rotation:** planned command (M6). Keys are stored encrypted in the `signing_keys` collection; the active key signs, retiring keys stay in JWKS.

## 13. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `invalid_redirect_uri` | Redirect URI in app ≠ registered URI (exact match, including trailing slash) |
| `invalid_client` | Wrong secret, or secret rotated; regenerate in Console |
| Login loops back to login page | Cookies blocked: check `ISSUER_URL`, HTTPS, `SameSite`, and that app and issuer domains are correct |
| "You don't have access to this app" | No entitlement for user/workspace × app; grant in Console |
| `id_token` validation fails in app | Clock skew > 60 s, wrong `aud` (client ID) or stale JWKS cache |
| Mongo transaction errors | Replica set not initiated yet — wait until `mongo` is healthy (`docker compose ps`); the health check runs `rs.initiate` on first start |
| `docker compose up` says `network publicweb declared as external, but could not be found` | The external `publicweb` network does not exist on this machine. It is managed outside this project — ask DevOps / set up the shared reverse proxy |
| `required variable … is missing a value` | Fill that value in `.env` (copy from `.env.example`) |
| Site loads but shows 502 Bad Gateway | Upstream container is starting or unhealthy: `docker compose ps`, `docker compose logs <service>` |
| Cookies not `Secure` / wrong issuer URL | Reverse proxy not sending `X-Forwarded-Proto: https`, or `PUBLIC_URL` wrong in `.env` |
| Console assets 404 under `/admin/` | Vite `base` must be `'/admin/'` in `console/vite.config.ts` |
| Server log: `MongoServerError: Authentication failed` | The app user's password in MongoDB ≠ `MONGO_APP_PASSWORD` in `.env`. `docker compose up -d` runs `mongo-init`, which creates the user or syncs its password — check `docker compose logs mongo-init`. Also check the password uses only letters, digits, `- _ . ~` |
| `mongo-init` exits with `Authentication failed` | `MONGO_ROOT_PASSWORD` in `.env` differs from the root password set on the very first start (MongoDB never changes it afterwards). Put the original root password back in `.env`, or — only if there is no data to keep — `docker compose down -v` and start again |
| Emails not arriving | Check `SMTP_*` in `.env` and `docker compose logs server`; for local testing point SMTP at a test inbox service |
| SAML "signature invalid" | IdP certificate rotated; re-upload metadata |
| LDAP "invalid credentials" for all users | Bind DN/password wrong or LDAPS certificate not trusted |

## 14. Glossary

| Term | Meaning |
|---|---|
| IdP | Identity Provider — SampGuard itself |
| RP / Client | Relying Party — an app that logs in via SampGuard (SampForce etc.) |
| OIDC | OpenID Connect — identity layer on OAuth 2.0 |
| PKCE | Proof Key for Code Exchange — protects the code flow |
| JWKS | JSON Web Key Set — public keys to verify SampGuard tokens |
| SAML | XML-based SSO standard used by many enterprises |
| LDAP / AD | Directory protocol / Microsoft Active Directory |
| SCIM | Standard for provisioning users from a client's system |
| Entitlement | Permission for a workspace/user to use an app with a role |
| Connector | A pluggable login method |
| Workspace | A client company (tenant) |
