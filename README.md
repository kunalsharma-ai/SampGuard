# SampGuard

**SampGuard by Sampledge — one secure login for every Sampledge and Frequent Research application.**

SampGuard is the central identity and access platform for SampForce, SampBidx, SampCrew, SampCode, SampConnect, SampTrek, SampAudience, Talk2Tax and every future application. It provides:

- **Single Sign-On (SSO)** across all apps through one connector (OpenID Connect / OAuth 2.1)
- **Multi-protocol support**: OIDC, OAuth 2.1, SAML 2.0, LDAP / Active Directory, social logins, passkeys, MFA, SCIM provisioning
- **Admin Console**: applications registry, users, workspaces, entitlements, login-method controls, audit logs, overview dashboard
- **Super Workspace**: the client-facing launcher that shows every app a user is entitled to
- **Website onboarding**: sign-ups from sampledge.com land in an approval queue and become accounts with app access

> Status: **Documentation / design phase.** No application code yet. See [`docs/`](docs/README.md).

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
| Deployment | Separate Docker containers for frontend and backend; no monorepo tooling |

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
├── deploy/               # Dockerfiles, compose, nginx samples
├── README.md
└── .gitignore
```

## Licence

Proprietary — © Frequent Research / Sampledge. All rights reserved.
