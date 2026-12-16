# SampGuard

**SampGuard by Sampledge — one secure login for every Sampledge and Frequent Research application.**

SampGuard is the central identity and access platform for SampForce, SampBidx, SampCrew, SampCode, SampConnect, SampTrek, SampAudience, Talk2Tax and every future application. It provides:

- **Single Sign-On (SSO)** across all apps through one connector (OpenID Connect / OAuth 2.1)
- **Multi-protocol support**: OIDC, OAuth 2.1, SAML 2.0, LDAP / Active Directory, social logins, passkeys, MFA, SCIM provisioning
- **Admin Console**: three things to manage — **Login methods** (providers: email & password, Google, Microsoft, LinkedIn, Apple, Facebook, GitHub, X, Zoho, any OIDC company login), **Applications** (consumers / OIDC clients, each open or restricted), and **Users & Admins** (identity, per-app access, console roles) — plus IP blocking, audit log and overview
- **Super Workspace**: the sign-in page for every app and a launcher that shows the apps a user can use
- **Sign-up**: optional email sign-up (name + email → set-password link), or sign-up through any social / company login that allows it

> Status: **v0.2** (providers + consumers scope — see [docs/11](docs/11-providers-consumers.md)) — identity server, Admin Console and Super Workspace are implemented. See [Implementation Status](docs/10-implementation-status.md) for what is built, verified and next. See [`docs/`](docs/README.md).

## Documentation

| # | Document | Purpose |
|---|---|---|
| 1 | [PRD – Product Requirements](docs/01-PRD.md) | Why we build it, who it is for, scope, success metrics |
| 2 | [FRD – Functional Requirements](docs/02-FRD.md) | Every feature, numbered and testable |
| 3 | [NFR – Non-Functional Requirements](docs/03-NFR.md) | Security, performance, availability, compliance |
| 4 | [Use Cases](docs/04-use-cases.md) | Actors and step-by-step use cases |
| 5 | [Sequence Diagrams](docs/05-sequence-diagrams.md) | Mermaid diagrams for every key flow |
| 6 | [Milestones](docs/06-milestones.md) | Phased delivery plan with exit criteria |
| 7 | [Comparison & Positioning](docs/07-comparison.md) | How SampGuard compares with Keycloak, Auth0, Okta, Zitadel, etc. |
| 8 | [Recommendations](docs/08-recommendations.md) | Tech decisions, security advice, open decisions |
| 9 | [Developer Guide](docs/09-developer-guide.md) | How to set up, build, extend and connect apps |
| 10 | [Implementation Status & API](docs/10-implementation-status.md) | What v0.1 contains, API reference, first-run checklist |
| – | [AGENTS.md](AGENTS.md) | Rules for AI coding agents working in this repo |

Diagrams use [Mermaid](https://mermaid.js.org/) and render directly on GitHub.

## Planned stack

Aligned with the Sampledge engineering standard:

| Layer | Choice |
|---|---|
| Identity server / API | Node.js 24, Express, TypeScript, `oidc-provider` (OpenID Certified) for tokens, APIs under `/api/v1` |
| Login methods | Passport.js strategies (local, Google, Microsoft, SAML, LDAP) |
| Admin CRUD | `express-web-tools` (pinned version) |
| Admin Console & Super Workspace | React + Vite + TypeScript, browser routing |
| Database | MongoDB + Mongoose (replica set); Redis for sessions, rate limits and short-lived codes |
| Events | NATS JetStream; signed webhooks for external apps |
| SAML / LDAP / Passkeys | `@node-saml/passport-saml`, `ldapts` / `passport-ldapauth`, `@simplewebauthn/server` |
| Password hashing | Argon2id |
| Deployment | Docker Compose: nginx gateway `sampguard` (only service on external `publicweb` network), multi-stage images (`development` / `production` via `APP_ENV`), no published ports; no monorepo tooling |

## Planned repository layout

```
sampguard/
├── docs/                 # PRD, FRD, NFR, use cases, diagrams, milestones
├── server/               # Identity server + Admin API (Express, oidc-provider)
├── console/              # Admin Console (React + Vite)
├── workspace/            # Super Workspace portal (React + Vite)
├── sdk/
│   ├── node/             # @sampledge/sampguard-express middleware
│   └── react/            # @sampledge/sampguard-react login helper
├── deploy/
│   ├── gateway/          # nginx gateway config (only public entry point)
│   └── mongo/            # MongoDB init script (least-privilege app user)
├── compose.yaml          # Docker Compose: all services, no published ports
├── compose.dev.yaml      # development overlay (live reload)
├── .env.example
├── AGENTS.md
├── README.md
└── .gitignore
```

## Quick start (Docker Compose)

Prerequisite: the external Docker network `publicweb` with a reverse proxy on it (managed outside this project; it terminates TLS and forwards to `http://sampguard:8080`).

```bash
cp .env.example .env        # set APP_ENV, PUBLIC_URL, all secrets, SMTP and BOOTSTRAP_ADMIN_*
docker compose up -d --build
docker compose ps           # wait until services are healthy
```

Then open `PUBLIC_URL/admin/` and sign in with the bootstrap admin. Full checklist: [Implementation Status §5](docs/10-implementation-status.md#5-first-run-checklist-on-the-server).

| URL | What |
|---|---|
| `/` | Super Workspace — app launcher; also the sign-in screen for every app |
| `/register` | Email sign-up (shown only when the email & password method allows sign-up) |
| `/admin/` | Admin Console |
| `/oidc/.well-known/openid-configuration` | OIDC discovery for connecting apps |

Only the gateway service `sampguard` is attached to `publicweb`; no service publishes a port. Details: [Developer Guide §2 and §12](docs/09-developer-guide.md) and [ADR 0001](docs/adr/0001-docker-compose-topology.md).

## End-to-end tests

Cypress suite (browser journeys, OIDC protocol, admin API, security, rate limits) with a mock social provider and a mail catcher: see [e2e/README.md](e2e/README.md).

## Licence

Proprietary — © Frequent Research / Sampledge. All rights reserved.
