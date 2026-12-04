# Recommendations — SampGuard

Version 0.1 · 3 Dec 2026

Technical and process recommendations for building and running SampGuard. Each item has a status:
**✅ Accepted** · **🟡 Recommended – awaiting confirmation** · **🔵 Later**

---

## 1. Technology decisions

| # | Decision | Status | Why |
|---|---|---|---|
| R-01 | Node.js 24 + Express + **TypeScript (strict)** for `server/` | ✅ | Team standard; types catch auth bugs early |
| R-02 | MongoDB + **Mongoose** (3-node replica set) | ✅ | Team standard; replica set gives transactions + failover |
| R-03 | `express-web-tools` for Admin API CRUD, **version pinned exactly**, code reviewed before upgrades; **its JWT/bcrypt helpers not used** | ✅ | Standardised CRUD, less boilerplate. Package is young (first release Feb 2026) with a single maintainer, so pin and review |
| R-04 | **Hybrid auth:** Passport.js strategies for *how users log in*; `oidc-provider` for *issuing tokens to apps* (JWT, RS256/ES256) | ✅ (implemented in v0.1) | Keeps Passport for the team while getting certified, complete OIDC (SSO, refresh rotation, logout everywhere, discovery, JWKS). Pure Passport + hand-made JWT would mean writing the riskiest code ourselves and would not be full OIDC |
| R-05 | Argon2id for passwords | ✅ | Current best practice (OWASP); resistant to GPU cracking |
| R-06 | Redis for sessions, OTP, rate limiting, lockouts | ✅ | Fast, TTL-based; required by `oidc-provider` adapter pattern |
| R-07 | **NATS JetStream** (native protocol) for internal events; signed webhooks for external apps | ✅ | Durable, fast event delivery to Samp* apps. MQTT only if IoT/mobile clients need direct events later |
| R-08 | React + Vite + TypeScript for Console & Workspace; Tailwind + shadcn/ui | ✅ | Team standard; fast, accessible components |
| R-09 | `zod` for config and request validation | ✅ | One validation approach across server and frontends |
| R-10 | `pino` structured logging with redaction | ✅ | Fast; redaction prevents secret leaks |
| R-11 | `ldapts` (not `ldapjs`, which is decommissioned) | ✅ | Maintained, promise-based |
| R-12 | `@node-saml/node-saml` / `@node-saml/passport-saml` | ✅ | Maintained successor of `passport-saml` |
| R-13 | `@simplewebauthn/*` for passkeys | 🔵 M5 | Most-used WebAuthn library for Node |
| R-14 | Record every stack decision as an **ADR** in `docs/adr/` | ✅ | Future team knows *why* |
| R-15 | **Docker Compose topology** per [ADR 0001](adr/0001-docker-compose-topology.md): nginx gateway `sampguard` is the only service on external `publicweb`; no published ports; project network `sampguard`; no `container_name`; TLS at the external reverse proxy | ✅ | Minimal attack surface, same layout in dev and prod |
| R-16 | **Multi-stage Dockerfiles**, stage chosen by `APP_ENV` in `.env`; dev live reload via optional `compose.dev.yaml` overlay (`COMPOSE_FILE`) | ✅ | One Dockerfile per app, no dev/prod drift |
| R-17 | Path-based routing on one origin: `/` workspace, `/admin/` console, `/api/` `/oidc/` `/saml/` `/scim/` server; issuer `${PUBLIC_URL}/oidc` | ✅ | No CORS, first-party cookies, one TLS certificate |
| R-18 | Optional second `internal: true` network for MongoDB/Redis/NATS (blocks their outbound internet) | 🔵 | Extra isolation; needs ADR change because ADR 0001 mandates one project network |
| R-19 | Managed or multi-node MongoDB for production HA; Compose MongoDB is a single-node replica set | 🔵 GA | Removes single point of failure |
| R-21 | `express-web-tools` usage rules: (a) a **new `CrudController` per request** — it stores the request on the instance, so a shared instance mixes users between concurrent requests; (b) declare `created`/`updated`/`deleted` audit fields in schemas — the library writes them but does not define them, so Mongoose would drop them; (c) schema options such as `toJSON` are dropped by `MongooseModel`; (d) set `logpath` (done in the Dockerfile) — the library writes a log file at import and **crashes the process** if it cannot. Report (a) and (d) to the library author | ✅ | Found while integrating 1.0.24 |
| R-22 | Frontends use Tailwind CSS only for now; add shadcn/ui components when the UI grows | ✅ | Keeps bundles small (≈ 125 KB gzipped) |
| R-23 | Keep `TRUST_PROXY` equal to the real number of proxies in front of the server (2 with the external reverse proxy + gateway). IP blocks and rate limits trust only the last N `X-Forwarded-For` hops; a wrong value either breaks blocking (everyone looks like the proxy) or lets clients spoof their IP | ✅ | FR-SEC-07/08 |
| R-24 | Block at the edge too: for large attacks, also block ranges in the external reverse proxy / firewall. SampGuard IP blocks protect sign-in and SampGuard pages, not the whole server | 🔵 | Defence in depth |
| R-20 | Build images in CI, tag by git SHA, push to a private registry; servers pull instead of building | 🔵 M6 | Faster, reproducible deploys and easy rollback |

## 2. Security recommendations

1. **Pen-test before GA** by an independent firm; fix all critical/high findings.
2. **MFA mandatory for all console admins** from day one; step-up MFA for Talk2Tax (finance data).
3. **Signing keys** in a KMS/HSM when budget allows (🔵); until then, encrypted at rest, rotated every 90 days.
4. **Short access tokens (10 min) + refresh rotation** with reuse detection — limits damage from a stolen token.
5. **Breached-password check** at sign-up and reset.
6. **Credential-stuffing defence:** per-IP + per-account rate limits, CAPTCHA after anomalies, new-device alerts.
7. **No plaintext passwords by email** — activation links only.
8. **Separate admin console domain** (e.g. `admin.sampguard…`) with IP allow-list for internal staff (🔵).
9. **Dependency hygiene:** Dependabot + `npm audit` in CI; review every new dependency.
10. **Secrets:** environment variables in production via the host's secret store; `.env.example` placeholders only.
11. **Backups:** encrypted, tested restore monthly (RPO ≤ 1 h, RTO ≤ 4 h).
12. **Incident runbooks** written before GA: compromised client secret, key rotation, mass logout, IdP outage.

## 3. Architecture recommendations

1. **Connector plugin interface** for every login method (`AuthConnector`): new methods never touch core flows.
2. **Entitlement check at `/authorize`**: no token without access to that app.
3. **Apps verify JWTs locally via cached JWKS** so short SampGuard outages don't log everyone out.
4. **Back-channel logout + NATS `session.revoked`** for instant revocation across apps.
5. **Stateless API nodes** (≥ 2) behind a load balancer; all state in MongoDB/Redis.
6. **One SDK per platform** (`@sampledge/sampguard-express`, `@sampledge/sampguard-react`) so all apps integrate the same way.
7. **Sandbox environment** with test clients and test users for app developers.

## 4. Product / process recommendations

1. **Pilot with 2 apps first** (SampForce + SampBidx), then migrate the rest.
2. **Approval queue with SLAs** — target ≤ 4 business hours from sign-up to activation; auto-approve low-risk plans later.
3. **Workspace Owners self-manage** members and seats — reduces support load.
4. **Branding:** login page shows the app the user came from (SampForce logo etc.) under one SampGuard design.
5. **Status page** for SampGuard; it is the front door to every product.
6. **Trademark check** for the name "SampGuard" in India (IP India public search) before public launch.

## 5. Open decisions (need owner input)

| # | Question | Default if no answer |
|---|---|---|
| D-01 | Hybrid (Passport + `oidc-provider`) vs pure Passport + custom JWT | Hybrid — implemented in v0.1 |
| D-02 | Hosting provider (AWS / VPS / Hostinger) | Docker Compose host with existing `publicweb` reverse proxy |
| D-03 | Email provider (SMTP / SES / Zoho) | SMTP via provider of choice |
| D-04 | Login domain | `accounts.sampledge.com` |
| D-05 | Data residency | India region |
| D-06 | Manual vs auto-approval rules | Manual for all at launch |
| D-07 | Login methods at launch | Email + password, email OTP, Google, Microsoft, TOTP MFA |
| D-08 | Does MADP (panel Super Admin) use SampGuard? | Yes, in M7 |
