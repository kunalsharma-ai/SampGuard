# Milestones & Delivery Plan — SampGuard

Version 0.1 · 3 Dec 2026 · Related: [PRD](01-PRD.md) · [FRD](02-FRD.md)

Durations assume a core team of 2 backend, 1–2 frontend, 1 QA, part-time DevOps/security. Dates are indicative and will be fixed once open questions in the PRD are answered.

## Timeline

```mermaid
gantt
  title SampGuard roadmap (indicative)
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  section Foundation
  M0 Discovery & design          :m0, 2026-12-07, 7d
  M1 Core identity server        :m1, after m0, 21d
  section Product
  M2 Admin Console & Super Workspace :m2, after m1, 21d
  M3 Website onboarding & approval   :m3, after m2, 7d
  section Rollout
  M4 Pilot apps (SampForce, SampBidx) :m4, after m3, 10d
  M5 Enterprise protocols (SAML, LDAP, SCIM, enterprise OIDC) :m5, after m4, 21d
  M6 Hardening, pen-test, GA          :m6, after m5, 10d
  M7 Remaining apps migrated          :m7, after m6, 14d
```

## Status (3 Dec 2026)

v0.1 delivers most of **M1** (core OIDC, password login, entitlements, audit), **M2** (Console and Super Workspace) and **M3** (website onboarding). Remaining M1 items: MFA, email OTP, Google/Microsoft, forgot-password. Details: [Implementation Status](10-implementation-status.md).

## Milestone details

### M0 — Discovery & design (≈ 1 week)
**Scope:** Answer PRD open questions; finalise domain, hosting, email provider; data model; API contract (OpenAPI draft); UI wireframes for login, console, Super Workspace; threat model (STRIDE).
**Deliverables:** Signed-off PRD/FRD/NFR v1.0, wireframes, OpenAPI v0.1, threat model.
**Exit criteria:** Decisions logged; backlog created with FR IDs.

### M1 — Core identity server (≈ 3 weeks)
**Scope:** Express + `oidc-provider` on MongoDB/Redis; discovery, JWKS, Authorization Code + PKCE, Client Credentials, refresh rotation, introspection, revocation, logout (RP-initiated + back-channel); email+password, email OTP, Google, Microsoft; TOTP MFA + recovery codes; lockout, rate limits, CAPTCHA; entitlement check at authorize; audit log; Docker dev setup.
**FR:** FR-AUTH-01…09, FR-LM-01…03/09/10/11, FR-MFA-01/03/04/05, FR-SEC-01/02/04/05, FR-ENT-04.
**Exit criteria:** OIDC conformance (Basic/Config OP profiles) passing in CI; E2E flows 2, 3, 8, 11 green; sample Express app logs in.

### M2 — Admin Console & Super Workspace (≈ 3 weeks)
**Scope:** Console: overview dashboard, applications registry (+ Add Application), users, workspaces, entitlements, login-method & policy pages, branding, email templates, audit viewer, console RBAC with MFA. Super Workspace: app launcher, workspace switcher, profile/security, sessions, owner member management.
**FR:** FR-APP-01…07/09, FR-USR-01/02, FR-WS-01/02, FR-ENT-01/02, FR-CON-01…10, FR-WSP-01…06.
**Exit criteria:** Flow 9 (add app) works with zero server code change; WCAG AA audit of key pages; responsive checks.

### M3 — Website onboarding & approval (≈ 1 week)
**Scope:** Registration API + embeddable form for sampledge.com; email verification; approval queue; activation emails; status emails; SampForce lead webhook.
**FR:** FR-REG-01…10, FR-NOT-01/03.
**Exit criteria:** Flow 1 end-to-end on staging with real email; spam tests pass.

### M4 — Pilot apps (≈ 1.5 weeks)
**Scope:** Release `@sampledge/sampguard-express` and `@sampledge/sampguard-react` SDKs; integrate **SampForce** and **SampBidx**; migrate their existing users (if any) with hash import; webhooks.
**FR:** FR-PRV-02/04, FR-USR-03.
**Exit criteria:** Both apps use SampGuard as their only login in staging; SSO between them; logout everywhere works; rollback plan tested.

### M5 — Enterprise protocols (≈ 3 weeks)
**Scope:** SAML SP (inbound corporate SSO), enterprise OIDC federation, home-realm discovery + domain verification, LDAP/AD connector with group → role mapping, SAML IdP for SAML-only apps, SCIM 2.0, passkeys, LinkedIn/Apple.
**FR:** FR-SAML-01…05, FR-LDAP-01…04, FR-LM-04/05/07/08, FR-WS-03, FR-PRV-01, FR-MFA-02.
**Exit criteria:** Tested against at least Microsoft Entra ID (SAML + OIDC), Okta dev tenant, Google Workspace, and an OpenLDAP/Samba-AD test directory.

### M6 — Hardening & GA (≈ 1.5 weeks)
**Scope:** External penetration test & fixes; load test (200 logins/s); backup/restore drill; key-rotation drill; runbooks; monitoring & alerts; status page; production deployment (HA).
**NFR:** all NFR-SEC, NFR-AV, NFR-OB, NFR-OP.
**Exit criteria:** No open critical/high findings; SLOs met in load test; GA sign-off.

### M7 — Remaining apps (≈ 2 weeks, can overlap)
**Scope:** SampCrew, SampCode, SampConnect, SampTrek, SampAudience, Talk2Tax; optional MADP (panel Super Admin).
**Exit criteria:** 100% of live Sampledge apps on SampGuard; per-app logins retired.

### Later (backlog)
Billing-driven entitlements (Razorpay/Stripe), mobile OTP (SMS/WhatsApp), device code flow, PAR/DPoP, on-prem LDAP agent, LDAP server façade, risk-based authentication, Hindi + other UI languages, admin mobile view, bug-bounty programme.

## RACI (summary)

| Activity | Product owner (Kunal) | Tech lead | Developers | QA | Security reviewer |
|---|---|---|---|---|---|
| Requirements sign-off | A | R | C | C | C |
| Architecture & threat model | C | A/R | C | I | R |
| Build | I | A | R | C | I |
| Testing | I | A | C | R | C |
| Pen-test & GA | A | R | C | C | R |

R = Responsible, A = Accountable, C = Consulted, I = Informed.
