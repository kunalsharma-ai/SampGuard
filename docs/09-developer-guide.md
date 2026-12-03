# Developer Guide — SampGuard

Version 0.1 · 3 Dec 2026 · For: SampGuard core developers **and** developers connecting Samp* apps.

> Status: the codebase is being scaffolded. Commands and paths below describe the agreed structure; they become runnable as each milestone lands (see [Milestones](06-milestones.md)).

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
12. Deployment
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

## 2. Local setup

```bash
git clone https://github.com/kunalsharma-ai/SampGuard.git
cd SampGuard

# 1. Dependencies: MongoDB (replica set), Redis, NATS (JetStream), Mailpit (fake SMTP)
docker compose -f deploy/docker-compose.dev.yml up -d

# 2. Server
cd server
cp .env.example .env          # fill placeholders; never commit .env
npm ci
npm run keys:generate          # creates local dev signing keys (git-ignored)
npm run seed                   # super admin + Samp* apps + sandbox users
npm run dev                    # http://localhost:4000

# 3. Admin Console
cd ../console && cp .env.example .env && npm ci && npm run dev   # http://localhost:5173

# 4. Super Workspace
cd ../workspace && cp .env.example .env && npm ci && npm run dev # http://localhost:5174
```

Local URLs:

| Service | URL |
|---|---|
| OIDC discovery | http://localhost:4000/.well-known/openid-configuration |
| Admin API docs (OpenAPI) | http://localhost:4000/api/v1/docs |
| Mailpit (see sent emails) | http://localhost:8025 |
| NATS monitoring | http://localhost:8222 |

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
deploy/                     Dockerfiles, compose files, nginx/caddy samples
docs/                       all documentation (this file)
```

## 4. Configuration & environment variables

All config is validated at boot (`server/src/config/index.ts`). The server refuses to start with missing or invalid values.

| Variable | Example (placeholder) | Notes |
|---|---|---|
| `NODE_ENV` | `development` | `production` enables strict cookies/HSTS |
| `PORT` | `4000` | |
| `ISSUER_URL` | `http://localhost:4000` | Must equal the public HTTPS URL in prod (e.g. `https://accounts.sampledge.com`) |
| `MONGODB_URI` | `mongodb://localhost:27017/sampguard?replicaSet=rs0` | Replica set required (transactions) |
| `REDIS_URL` | `redis://localhost:6379` | |
| `NATS_URL` | `nats://localhost:4222` | |
| `MASTER_KEY` | `<32-byte base64>` | Encrypts integration secrets (AES-256-GCM). Store in secret manager |
| `COOKIE_SECRETS` | `<comma-separated random strings>` | Rotate by prepending a new one |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | Mailpit: `localhost` / `1025` | |
| `CAPTCHA_SECRET` | `<placeholder>` | Turnstile / reCAPTCHA |
| `CONSOLE_ORIGIN` / `WORKSPACE_ORIGIN` | `http://localhost:5173` / `:5174` | CORS allow-list |

Social and enterprise connection secrets (Google, Microsoft, SAML, LDAP) are **not** env vars — they are configured in the Admin Console and stored encrypted in MongoDB.

Frontends only receive **public** values (`VITE_API_URL`, `VITE_ISSUER_URL`). Never put secrets in `VITE_*` variables — they are bundled into the browser.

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

Use `express-web-tools` for plain CRUD resources (applications, workspaces, templates, registrations). Do **not** use its JWT or bcrypt helpers.

```ts
// server/src/modules/email-templates/model.ts
import { Schema } from 'mongoose';
import { MongooseModel } from 'express-web-tools';

export interface IEmailTemplate { key: string; subject: string; html: string; locale: string; }

const schema = new Schema<IEmailTemplate>({
  key:     { type: String, required: true },
  subject: { type: String, required: true },
  html:    { type: String, required: true },
  locale:  { type: String, default: 'en' },
});
schema.index({ key: 1, locale: 1 }, { unique: true });

export const EmailTemplate = new MongooseModel<IEmailTemplate>(
  'EmailTemplate', schema, null, null,
  { softDelete: true, auditEnforce: true, timestamps: true, multitenant: false }
).model();
```

```ts
// server/src/modules/email-templates/routes.ts
import { Router } from 'express';
import { CrudController } from 'express-web-tools';
import { EmailTemplate, IEmailTemplate } from './model';
import { requireAdmin } from '../../middleware/require-admin';
import { validate } from '../../middleware/validate';
import { createTemplateSchema, updateTemplateSchema } from './schemas';

class EmailTemplateController extends CrudController<IEmailTemplate> {
  constructor() { super(EmailTemplate); }
}
const c = new EmailTemplateController();

export const router = Router()
  .use(requireAdmin('templates:write'))
  .get('/',      c.list)                                   // check exact method names in the pinned version
  .post('/',     validate(createTemplateSchema), c.create)
  .patch('/:id', validate(updateTemplateSchema), c.update)
  .delete('/:id', c.remove);
// mounted at /api/v1/admin/email-templates
```

Checklist for every new resource:
- [ ] `zod` schemas for create/update
- [ ] admin permission guard (`requireAdmin('<resource>:<action>')`)
- [ ] audit events on create/update/delete
- [ ] indexes for unique fields and common filters
- [ ] OpenAPI entry
- [ ] tests (list/create/update/delete + permission denied)

> The method names (`list`, `create`, …) shown above are illustrative. Check the exported API of the **pinned** `express-web-tools` version and keep a thin wrapper in `server/src/lib/crud.ts` so an upgrade only touches one file.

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

1. Admin Console → **Applications → + Add Application** → copy Client ID + Secret (shown once).
2. Add redirect URI, e.g. `https://sampforce.sampledge.com/auth/callback`.
3. In the app (Express):

```bash
npm i @sampledge/sampguard-express
```

```ts
import express from 'express';
import { sampguard, requireAuth, requireRole } from '@sampledge/sampguard-express';

const app = express();
app.use(sampguard({
  issuer: process.env.SAMPGUARD_ISSUER!,          // https://accounts.sampledge.com
  clientId: process.env.SAMPGUARD_CLIENT_ID!,
  clientSecret: process.env.SAMPGUARD_CLIENT_SECRET!,
  redirectUri: process.env.SAMPGUARD_REDIRECT_URI!,
  scopes: ['openid', 'profile', 'email', 'entitlements'],
}));                                               // adds /auth/login, /auth/callback, /auth/logout, back-channel logout

app.get('/dashboard', requireAuth(), (req, res) => res.json(req.user));
app.get('/admin', requireRole('Admin'), handler);
```

4. React SPA:

```tsx
import { SampGuardProvider, useSampGuard } from '@sampledge/sampguard-react';
// <SampGuardProvider issuer=... clientId=... redirectUri=...> (PKCE, no secret in browser)
const { user, login, logout, isAuthenticated } = useSampGuard();
```

5. Already using Passport in the app? Use `passport-openidconnect` or `openid-client` pointed at the SampGuard issuer — it is standard OIDC.
6. Token claims you can rely on: `sub`, `email`, `name`, `workspace_id`, `workspace_role`, `app_roles`, `amr`, `acr`.
7. Verify access tokens on APIs with `jose` + JWKS (`/jwks`), checking `iss`, `aud`, `exp`.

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
npm run test:e2e     # Playwright (needs docker compose up)
npm run coverage     # target ≥ 80% on server/src/oidc and connectors
```

## 11. Git workflow, commits & PRs

- Branches: `feat/<short-name>`, `fix/<short-name>`, `docs/<short-name>`, `chore/<short-name>`. No direct commits to `main`.
- Conventional Commits with requirement IDs: `feat(registrations): approval queue (FR-REG-05)`.
- PR template must include: what/why, FR/NFR IDs, screenshots for UI, tests run, security impact, new dependencies (name, version, reason, size).
- At least 1 reviewer; **2 reviewers** for anything under `server/src/oidc`, `connectors`, `lib/crypto`, or cookie/CORS config.
- Squash-merge; delete branch after merge.

## 12. Deployment

- Three images: `sampguard-server`, `sampguard-console`, `sampguard-workspace` (see `deploy/`).
- Production needs: HTTPS (TLS 1.2+), MongoDB replica set, Redis, NATS JetStream, SMTP provider, ≥ 2 server replicas.
- Release flow: PR merged → CI builds & tests → image tagged with git SHA → deploy to staging → smoke tests → manual approval → production (rolling).
- Rollback: redeploy previous image tag; DB migrations must be backward compatible.
- Key rotation: `npm run keys:rotate` adds a new signing key; old key stays in JWKS until all its tokens have expired.

## 13. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `invalid_redirect_uri` | Redirect URI in app ≠ registered URI (exact match, including trailing slash) |
| `invalid_client` | Wrong secret, or secret rotated; regenerate in Console |
| Login loops back to login page | Cookies blocked: check `ISSUER_URL`, HTTPS, `SameSite`, and that app and issuer domains are correct |
| "You don't have access to this app" | No entitlement for user/workspace × app; grant in Console |
| `id_token` validation fails in app | Clock skew > 60 s, wrong `aud` (client ID) or stale JWKS cache |
| Mongo transaction errors locally | MongoDB not started as replica set — use the dev compose file |
| Emails not arriving locally | Open Mailpit at http://localhost:8025 |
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
