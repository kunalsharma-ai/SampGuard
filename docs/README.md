# SampGuard — Documentation

| # | Document | Read when |
|---|---|---|
| 1 | [PRD](01-PRD.md) | You want the why, scope, personas and success metrics |
| 2 | [FRD](02-FRD.md) | You are building or testing a feature (IDs like `FR-AUTH-02`) |
| 3 | [NFR](03-NFR.md) | Security, performance, availability, compliance targets |
| 4 | [Use Cases](04-use-cases.md) | Actor-by-actor behaviour and alternate flows |
| 5 | [Sequence Diagrams](05-sequence-diagrams.md) | Exact message flows: OIDC, SAML, LDAP, logout, onboarding |
| 6 | [Milestones](06-milestones.md) | Delivery phases, exit criteria, roadmap |
| 7 | [Comparison](07-comparison.md) | How we compare to Keycloak, Auth0, Okta, Zitadel, etc. |
| 8 | [Recommendations](08-recommendations.md) | Agreed tech decisions, security advice, open decisions |
| 9 | [Developer Guide](09-developer-guide.md) | Setup, structure, adding APIs/connectors, connecting apps, testing, deployment |
| 10 | [Implementation Status & API](10-implementation-status.md) | What v0.1 contains, what was verified, what is next, API reference, first-run checklist |
| 11 | [Providers & Consumers (v0.2 scope)](11-providers-consumers.md) | **Current scope.** Login methods, apps, users/admins, app access rules, provider setup + callback URLs, migration from v0.1. Overrides older docs where they differ |

Architecture decisions: [`adr/`](adr/) — [ADR 0001 Docker Compose topology](adr/0001-docker-compose-topology.md).

Interactive product previews (demo data, single HTML files): [`preview/SampGuard-Preview-v2.html`](preview/SampGuard-Preview-v2.html) (current — source in [`preview/v2-source/`](preview/v2-source/), build with `node build.mjs`) and [`preview/SampGuard-Preview.html`](preview/SampGuard-Preview.html) (v1).

AI coding agents: read [`../AGENTS.md`](../AGENTS.md) before changing code.

**Traceability:** Use cases reference FR IDs; milestones list the FR/NFR IDs they deliver; tests should reference the same IDs.

**Change process:** Update the document version/date at the top, and add a line to the change log below.

## Change log

| Date | Version | Change |
|---|---|---|
| 2026-12-03 | 0.1 | Initial draft of PRD, FRD, NFR, use cases, sequence diagrams, milestones, comparison |
| 2026-12-03 | 0.2 | Product named **SampGuard** (was working title "Sampledge ID") |
| 2026-12-03 | 0.3 | Added AGENTS.md, Recommendations, Developer Guide; stack updated (Passport.js, express-web-tools, NATS) |
| 2026-12-03 | 0.4 | Docker Compose setup (gateway-only exposure, `publicweb`, multi-stage images via `APP_ENV`); ADR 0001; Developer Guide, NFR, Recommendations, AGENTS, README updated |
| 2026-12-03 | 0.5 | v0.1 application: server (OIDC provider, Passport login, entitlements, registrations, Admin API), Admin Console, Super Workspace; Implementation Status doc |
| 2026-12-04 | 0.6 | IP blocking for everyone / one user / many users (FR-SEC-07/08); interactive preview added under docs/preview |
| 2026-12-04 | 0.7 | Preview v2: dynamic sign-up fields and form builder, flexible login methods, multiple super admins (FR + MADP) with approvals, App connections manager, Companies module, themes and greetings; implementation backlog added to Implementation Status §3a |
| 2026-12-10 | 0.8 | **Scope simplified to providers + consumers + users/admins.** Removed workspaces/companies, registration approvals and entitlements; added login methods (Google, Microsoft, LinkedIn, Apple, Facebook, GitHub, X, Zoho, generic OIDC) with encrypted credentials, per-app access policy (open / restricted + access requests), per-app login methods, email sign-up with set-password link. New doc 11 |
| 2026-12-10 | 0.9 | Sign-in broker for SampConnect: `kc_idp_hint`, `identity_provider` / `given_name` / `family_name` claims, public provider list (doc 11 §8) |
