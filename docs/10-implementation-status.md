# Implementation Status & API Reference — SampGuard v0.1

Version 0.1 · 3 Dec 2026 · Related: [FRD](02-FRD.md) · [Milestones](06-milestones.md) · [Developer Guide](09-developer-guide.md)

This page says exactly what is built, what was verified, and what is still to do.

> **v0.2 (10 Dec 2026): scope changed.** Workspaces, registration approvals, entitlements and the 4 console roles described below were removed. Read [11 — Providers & Consumers](11-providers-consumers.md) for the current model, API and migration notes. The sections below describe v0.1 and are kept for history.

## 1. What is built (v0.1)

| Area | Built | FR IDs |
|---|---|---|
| **OIDC / OAuth 2.1 provider** | `oidc-provider` 9.16: discovery, JWKS, Authorization Code + **PKCE required for every client**, client credentials, refresh tokens with rotation, ID token, **JWT access tokens** (RFC 9068, `typ: at+jwt`, audience `urn:sampguard:app:<clientId>`), introspection, revocation, RP-initiated logout, back-channel logout. Implicit and password grants are not available. | FR-AUTH-01…09, 12 |
| **Entitlement enforcement** | Checked at login, on SSO into another app, on every token issue and **every refresh** (`findAccount`). Disabled users or revoked access → no token, refresh fails. | FR-ENT-04 |
| **Claims** | `sub`, `email`, `email_verified`, `name`, `workspace_id`, `workspace_role`, `app_roles` (in ID token; workspace and roles also in access token). | FR-AUTH-05 |
| **Login method** | Email + password via Passport connector (`passport-local`), Argon2id, uniform errors, dummy-hash timing protection, per-IP and per-email rate limits with 15-minute lockout (Redis). | FR-LM-01, FR-SEC-01 |
| **Connector framework** | `AuthConnector` interface + registry so Google/Microsoft/SAML/LDAP plug in without touching core flows. | FR-LM-11 |
| **Signing keys** | RS256 key generated on first start, stored AES-256-GCM-encrypted in MongoDB. | NFR-SEC-06 |
| **Client secrets** | Generated in the console, shown once, stored **only as SHA-256 hash** (`compareClientSecret` override). | FR-APP-02 |
| **Website registration** | Public API + form: honeypot, rate limit, email verification, no account enumeration. | FR-REG-01…04, 09 |
| **Approval** | Approve → workspace + owner user + entitlements in one MongoDB transaction → activation email. Reject / ask for info with email. | FR-REG-05, 06 |
| **Activation** | Single-use link (72 h), password policy, no emailed passwords. Admin invite uses the same flow. | FR-REG-06, 10 |
| **Admin Console** (`/admin/`) | Overview dashboard, sign-up queue, applications (+ Add Application, edit, rotate secret, retire), workspaces (members, grant/revoke app access, suspend), users (search, invite, disable/enable, sign out everywhere, resend activation, console roles), audit log with CSV export. Console roles: super / security / support / read-only. | FR-CON-01…09, FR-APP-01…07, 09, FR-USR-01, 02, FR-WS-01, 02, FR-ENT-01, 02 |
| **Super Workspace** (`/`) | Sign-in screen for every app, no-access page, registration, email confirmation, activation, app launcher (entitled apps only, with roles), change password (signs out everywhere). | FR-WSP-01, 03, 04 |
| **Events** | NATS JetStream stream `SAMPGUARD` (`sampguard.user.*`, `sampguard.entitlement.*`, `sampguard.session.revoked`, `sampguard.registration.*`, `sampguard.application.*`). | FR-PRV-02 (internal) |
| **IP blocking** | Block IPs or CIDR ranges (IPv4/IPv6) for **everyone**, **one user** or **many users**; optional expiry; "sign out everywhere"; recent-IP suggestions; hit counters; lock-out guard for the admin's own IP; client IP taken from trusted proxy hops only (no `X-Forwarded-For` spoofing). Enforced on sign-in, SSO into other apps and all browser-facing pages within 15 s. | FR-SEC-07, 08 |
| **Audit** | Every login, denial and admin action. | FR-CON-09 |
| **Pre-registered apps** | SampForce, SampBidx, SampCrew, SampCode, SampConnect, SampTrek, SampAudience, Talk2Tax (as drafts with default roles). | FR-APP-09 |
| **Bootstrap** | First super admin from `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD`. | — |

## 2. What was verified

| Check | Result |
|---|---|
| Server: `npm run typecheck`, `npm run lint`, `npm run build` | Pass |
| Server: 34 tests (`npm test`) | Pass — includes IP matching (global, single-user, multi-user, CIDR, IPv6, expiry) and a test that the client IP cannot be spoofed through `X-Forwarded-For` in either Express or oidc-provider; includes an **end-to-end OIDC flow against the real provider configuration** with in-memory storage: discovery (code + S256 only, no implicit/password), JWKS has no private parts, PKCE missing → rejected, unknown redirect URI → rejected, wrong client secret → `invalid_client`, code → ID token + JWT access token with `app_roles`, refresh rotation, reused refresh token → rejected, revoked access → refresh rejected, wrong PKCE verifier → rejected. Plus unit tests for encryption, Argon2id, password policy, entitlement decisions, config validation, client metadata. |
| Server boot | Compiled server loads, validates config and stops at the MongoDB connection (no MongoDB in the build environment). |
| Console and Workspace: `tsc` + `vite build` | Pass (JS 129 KB and 123 KB gzipped) |
| Workspace pages in a headless browser (mock API) | Sign-in (incl. error), registration, activation, mobile sign-in render with no console errors |
| `docker compose config` (dev + prod), nginx `-t`, hadolint | Pass |

**Not verified yet:** the full stack with real MongoDB, Redis and NATS (`docker compose up`), real email delivery, and the console against a live server. Do this first on the server: see §5.

## 3. Not built yet (next milestones)

| Item | FR | Milestone |
|---|---|---|
| TOTP 2-step verification, recovery codes, MFA policies, step-up | FR-MFA-01…06 | M1 remainder |
| Email OTP / magic link; forgot-password self-service | FR-LM-02, UC-08 | M1 remainder |
| Google and Microsoft login connectors | FR-LM-03 | M1 remainder |
| Per-workspace / per-app enable-disable of login methods | FR-LM-10 | M2 |
| Workspace Owner self-service (invite members, seats) in Super Workspace | FR-WSP-05, FR-WS-02 | M2 |
| Seat-limit enforcement | FR-ENT-02 | M2 |
| Signed outbound webhooks for external apps | FR-PRV-02 | M4 |
| `@sampledge/sampguard-express` and `@sampledge/sampguard-react` SDKs | FR-PRV-04 | M4 |
| SAML (SP + IdP), enterprise OIDC federation, LDAP/AD, SCIM, passkeys | FR-SAML-*, FR-LDAP-*, FR-PRV-01 | M5 |
| Breached-password API check, key rotation command, OpenAPI spec | NFR-SEC-03/06, FR-PRV-03 | M6 |

## 3a. Shown in Preview v2, not built in the application yet

[`preview/SampGuard-Preview-v2.html`](preview/SampGuard-Preview-v2.html) (source in [`preview/v2-source/`](preview/v2-source/)) is an **interactive design preview with demo data**. Nothing below exists in `server/`, `console/` or `workspace/` yet; each item needs models, Admin API endpoints, console screens and tests.

| Area | What the preview shows | Needed in the application |
|---|---|---|
| Dynamic sign-up | Field library (types, validation, conditions, visibility per surface, archive, recycle bin), form builder per audience/app with drag-and-drop and versioned publishing | `FieldDefinition`, `SignupForm` (versions) models; custom attributes on users; validation shared by API and UI |
| Login methods | Enable/rename/reorder/scope Google, Microsoft, LinkedIn, Apple, Facebook, email, phone OTP, magic link, SAML, OIDC; account-linking rule; write-only secrets | `LoginProvider` model with encrypted secrets (AES-256-GCM), Passport strategies loaded from config |
| Admins & roles | FR Super Admin, MADP, custom roles, permission matrix, second-approver for critical changes | RBAC model + middleware; `ApprovalRequest` workflow |
| App connections | Registry, 9-step wizard (Basic/Advanced/Developer), per-environment credentials, redirect validation, field and role mapping, 13 connection checks, monitoring, integration plan, SDK templates | `AppConnection` model per environment; real connectivity checks; signed webhooks; SDK packages |
| Companies | Per-company people, every sign-in (IP, location, device), sessions, app access, company login rules, audit, reports, per-person manage menu | `Company` model; `LoginEvent` collection (with IP geolocation); session listing and revoke API |
| Experience | 6 colour themes × dark/light, editable greetings, animated logo loader | Theme tokens in console/workspace; greeting templates in settings |

Before changing any existing app's login, record each app's stack and current login (Integration plan) — no app has been inspected yet.

## 4. API reference (v1)

All paths are behind the gateway on `PUBLIC_URL`. JSON responses: `{ data, meta? }` or `{ error: { code, message, details? } }`.

### OIDC (`/oidc`, standard — use any OIDC library)
| Path | Purpose |
|---|---|
| `GET /oidc/.well-known/openid-configuration` | Discovery |
| `GET /oidc/jwks` | Public signing keys |
| `GET /oidc/auth` | Authorization (Code + PKCE) |
| `POST /oidc/token` | Token (authorization_code, refresh_token, client_credentials) |
| `GET /oidc/session/end` | Logout |
| `POST /oidc/token/introspection`, `POST /oidc/token/revocation` | Introspection, revocation |

### Public (`/api/v1`)
| Method & path | Purpose |
|---|---|
| `GET /health` | Health of MongoDB, Redis, NATS |
| `GET /public-config` | Issuer and client IDs for the SPAs |
| `GET /catalog` | Apps shown on the registration form |
| `POST /registrations` | Website sign-up (always 202) |
| `POST /registrations/verify` | Confirm email `{ token }` |
| `POST /activation` | Set password `{ token, password }` |
| `GET /interaction/:uid`, `GET /interaction/:uid/details`, `POST /interaction/:uid/login`, `POST /interaction/:uid/abort` | Sign-in screen (used by the Super Workspace UI) |

### Super Workspace (`/api/v1/me`, bearer token issued to `sampguard-workspace`)
`GET /me` · `GET /me/apps` · `POST /me/password`

### Admin (`/api/v1/admin`, bearer token issued to `sampguard-console` + console role)
| Resource | Endpoints | Minimum role |
|---|---|---|
| Overview | `GET /overview` | read_only |
| Audit | `GET /audit?action=&actor=&result=&page=` | read_only |
| Registrations | `GET /registrations?status=`, `GET /:id`, `POST /:id/approve`, `POST /:id/reject` | read_only / support_admin |
| Applications | `GET /applications`, `GET /:id`, `POST /`, `PATCH /:id`, `POST /:id/rotate-secret`, `DELETE /:id` | read_only / security_admin / super_admin (delete) |
| Workspaces | `GET /workspaces`, `POST /`, `GET /:id`, `PATCH /:id`, `POST /:id/members`, `DELETE /:id/members/:userId`, `POST /:id/entitlements`, `DELETE /:id/entitlements/:entitlementId` | read_only / support_admin |
| IP blocks | `GET /ip-blocks?status=active\|expired\|removed&userId=`, `GET /ip-blocks/recent-ips?userIds=a,b`, `POST /ip-blocks` `{ entries[], scope: all\|users, userIds[], reason, durationHours, revokeSessions, confirmSelfBlock }`, `DELETE /ip-blocks/:id` (lift) | read_only / security_admin |
| Users | `GET /users?q=&status=&workspaceId=&page=`, `GET /:id`, `POST /` (invite), `PATCH /:id`, `POST /:id/disable`, `/enable`, `/revoke-sessions`, `/resend-activation` | read_only / support_admin (console roles: super_admin) |

## 5. First run checklist (on the server)

1. `cp .env.example .env`; set `APP_ENV`, `PUBLIC_URL`, all `change-me` values, `SMTP_*`, and `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD`.
2. Make sure the external `publicweb` network and its reverse proxy exist and forward your hostname to `http://sampguard:8080`.
3. `docker compose up -d --build` → `docker compose ps` (all healthy; `mongo-init` shows *exited (0)*) → `docker compose logs mongo-init` shows the app user created/synced → `docker compose logs server` shows "SampGuard server listening".
4. Open `PUBLIC_URL/admin/` → sign in as the bootstrap admin → change the password from the Super Workspace (**Security**) → remove `BOOTSTRAP_ADMIN_PASSWORD` from `.env`.
5. Applications → open SampForce → add its redirect URI, generate the secret, set status **active**.
6. Test a sign-up at `PUBLIC_URL/register`, approve it in **Sign-ups**, activate from the email, and open the app from the Super Workspace.
