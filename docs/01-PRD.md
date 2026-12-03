# Product Requirements Document (PRD) — SampGuard

| Field | Value |
|---|---|
| Product | SampGuard (central identity & access platform) |
| Owner | Kunal Sharma, Frequent Research / Sampledge |
| Version | 0.1 (draft) |
| Date | 3 Dec 2026 |
| Status | For review |

---

## 1. Problem statement

Sampledge runs a growing family of products — SampForce (sales), SampBidx (bidding), SampCrew (HR), SampCode (programming), SampConnect (chat), SampTrek (project management), SampAudience (DIY sample), Talk2Tax (accounts) — and more are planned. Today each application has (or would need) its own login, user table and password reset. This causes:

- **Clients juggle multiple accounts** and passwords for one subscription.
- **No single view** of who has access to what, across all apps.
- **Manual, inconsistent onboarding**: a sign-up on the website does not automatically become an account with the right app access.
- **Security risk**: every app re-implements password storage, lockouts, MFA — each one a separate attack surface.
- **Enterprise clients cannot use their own corporate login** (Microsoft Entra ID, Okta, Google Workspace, on-prem Active Directory), which blocks larger deals.
- **Every new app adds weeks of auth work** instead of plugging into something that exists.

## 2. Vision

> One identity, one login, every Sampledge app — and any app we build tomorrow connects in under a day.

SampGuard is the single source of truth for **who a user is** (authentication), **which workspace/company they belong to**, and **which apps and roles they may use** (authorization / entitlements).

## 3. Goals and non-goals

### Goals
| # | Goal |
|---|---|
| G1 | Single Sign-On across all Sampledge apps using open standards (OIDC / OAuth 2.1 first; SAML 2.0 and LDAP supported). |
| G2 | A central **Admin Console** giving a complete overview of applications, users, workspaces, entitlements, sessions and login activity. |
| G3 | **Pluggable applications**: add a new app from the console (no code change in SampGuard) and connect it with a small SDK. |
| G4 | **Pluggable login methods**: password, email OTP / magic link, social, passkeys, MFA, enterprise SAML/OIDC, LDAP/AD — switched on/off globally, per workspace or per app. |
| G5 | **Website-to-account automation**: website sign-ups enter an approval queue; approval provisions workspace, apps, roles and sends activation. |
| G6 | **Super Workspace** portal where users see and launch every app they are entitled to. |
| G7 | Enterprise readiness: SAML/OIDC federation with client IdPs, SCIM provisioning, audit logs, ISO 27001-aligned controls. |

### Non-goals (v1)
- Not a billing system — it **receives** plan/licence signals from Razorpay/Stripe flows but does not charge cards.
- Not a CRM — sign-up leads may be forwarded to SampForce, but lead management stays there.
- Not a general API gateway.
- No plaintext or reversible storage of user passwords, ever; admins cannot view user passwords.

## 4. Users and personas

| Persona | Description | Key needs |
|---|---|---|
| **Platform Super Admin** (Sampledge internal) | Owns the system | Full control of apps, login methods, admins, security policies |
| **Support / Ops Admin** (internal) | Handles approvals & user issues | Approve sign-ups, reset MFA, unlock accounts, view audit |
| **Sales / Read-only Admin** (internal) | Tracks clients | View workspaces, apps assigned, usage; no changes |
| **Workspace Owner** (client company admin) | Admin at a client company | Invite colleagues, assign app access within their licence, configure their company SSO |
| **End User** (client employee) | Uses one or more Sampledge apps | Log in once, see all apps, manage profile/password/MFA/devices |
| **Website Visitor / Prospect** | Signs up on sampledge.com | Simple sign-up, clear status, quick activation |
| **App Developer** (internal team) | Connects an app | Clear docs, SDK, sandbox client, predictable tokens/claims |

## 5. Scope — product capabilities

### 5.1 Identity Server (the connector)
- OpenID Connect Provider & OAuth 2.1 Authorization Server (Authorization Code + PKCE, Client Credentials, Refresh Token rotation, Device Code later).
- SAML 2.0 Identity Provider for apps that only speak SAML.
- Federation (inbound): sign in with Google, Microsoft, LinkedIn, Apple; enterprise OIDC & SAML IdPs per workspace.
- LDAP / Active Directory as an upstream directory for a workspace (bind authentication + attribute sync).
- Single logout (front/back-channel), session management, token revocation & introspection.

### 5.2 Admin Console
- Overview dashboard (users, pending approvals, logins/app, active sessions, failed logins, alerts).
- Application registry (“+ Add Application”) with client credentials, redirect URIs, protocol (OIDC/SAML), roles, logo, launch URL.
- Users, Workspaces, Entitlements (app + role + licence per workspace/user).
- Login Methods & Policies (enable/disable, MFA rules, password policy, session lifetimes, IP allow-lists).
- Sign-up approval queue.
- Audit & security logs, export.
- Internal admin roles (RBAC for the console itself).
- Email / SMS / WhatsApp template management.

### 5.3 Super Workspace (end-user portal)
- App launcher (tiles for entitled apps only), profile, password, MFA, passkeys, active devices, workspace switcher, notifications.

### 5.4 Website onboarding
- Public Registration API + embeddable form for sampledge.com.
- Spam protection, email verification, approval workflow, auto-approval rules, activation emails.

### 5.5 Developer kit
- `@sampledge/sampguard-express` middleware, `@sampledge/sampguard-react` helper, sample apps, OpenAPI spec, sandbox environment.

### 5.6 Provisioning
- SCIM 2.0 server (clients push users from their HR/IdP) and outbound webhooks to apps (user.created, entitlement.changed, user.disabled).

## 6. Key user journeys (summary)

1. **Prospect sign-up → approval → activation → first login → Super Workspace.**
2. **User opens SampForce, then SampBidx — no second login (SSO).**
3. **Admin adds a new application** and hands Client ID/Secret to developers.
4. **Enterprise client connects their Microsoft Entra ID / Okta (SAML or OIDC)** and their staff log in with company credentials.
5. **Client with on-prem Active Directory** authenticates through LDAP connector.
6. **User loses phone** → support resets MFA after identity verification.
7. **Employee leaves client company** → disabled via SCIM or Workspace Owner → sessions revoked in all apps.

Detailed flows: [Use Cases](04-use-cases.md), [Sequence Diagrams](05-sequence-diagrams.md).

## 7. Success metrics

| Metric | Target (6 months after GA) |
|---|---|
| Sampledge apps using SampGuard as sole login | 100% of live apps |
| Time to connect a new app | ≤ 1 developer-day |
| Sign-up → activated account (manual approval) | median ≤ 4 business hours |
| Login success rate (excluding wrong password) | ≥ 99.5% |
| Login p95 latency (server side) | ≤ 300 ms |
| Accounts with MFA or passkey enabled | ≥ 60% of admins/owners; ≥ 30% of users |
| Security incidents involving credential compromise | 0 |
| Password-reset support tickets | −50% vs. per-app baseline |

## 8. Assumptions
- Primary domain: `accounts.sampledge.com` (to be confirmed).
- Engineering standard: React + Vite, Node 24, Express, MongoDB, `/api/v1`, separate FE/BE containers.
- Transactional email provider available (SMTP / SES / Zoho — to be confirmed).
- Apps can be modified to use the SDK / standard OIDC.

## 9. Dependencies
- Hosting with Docker, HTTPS, MongoDB replica set and Redis.
- DNS control of sampledge.com.
- Google / Microsoft / LinkedIn / Apple developer apps for social login.
- SMS/WhatsApp provider for mobile OTP (optional, paid).
- Razorpay / Stripe webhooks for licence-driven entitlements (phase 2).

## 10. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Security flaws in a home-built IdP | Critical | Use OpenID-certified `oidc-provider`, vetted SAML/LDAP libraries; external penetration test before GA; bug-bounty later |
| Single point of failure (everyone logs in here) | High | HA deployment, health checks, stateless API nodes, DB replica set, runbooks, status page |
| Migration of existing app users | Medium | Import tool supporting existing hash formats; lazy re-hash on first login |
| Scope creep (too many protocols at once) | Medium | Phased milestones; OIDC first, SAML/LDAP after pilot apps are stable |
| Email deliverability | Medium | SPF, DKIM, DMARC; reputable provider; bounce handling |

## 11. Release plan
See [Milestones](06-milestones.md). Summary: M0 Design → M1 Core OIDC → M2 Console & Workspace → M3 Website onboarding → M4 Pilot apps → M5 Enterprise protocols (SAML, LDAP, SCIM) → M6 Hardening & GA.

## 12. Open questions
1. Final domain and brand (Sampledge vs Frequent Research).
2. Will MADP (panel Super Admin) authenticate through SampGuard?
3. Manual vs auto-approval rules per plan.
4. Login methods required at launch.
5. Hosting provider and data-residency requirement (India / EU).
6. Which apps already have users, and their current password-hash format.
7. Email and SMS/WhatsApp providers.
