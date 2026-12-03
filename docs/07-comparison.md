# Comparison & Positioning — SampGuard vs existing OAuth/OIDC tools

Version 0.1 · 3 Dec 2026

This document explains where SampGuard is genuinely better for **our** use case, and — just as important — where established tools are stronger, so that we make informed decisions.

> Note: pricing and licence terms of third-party products change often. Check each vendor's current pages before quoting figures to anyone.

## 1. The landscape

| Tool | Type | Strengths | Limitations for Sampledge |
|---|---|---|---|
| **Keycloak** | Open source (Java), self-hosted | Very complete: OIDC, SAML, LDAP/AD federation, mature, large community | Heavy to run and tune; Java stack (our team is Node); admin UI is technical, not built for client onboarding/approval or seats; customising flows/themes needs Java SPIs/FreeMarker |
| **Auth0** (Okta) | SaaS | Excellent developer experience, many integrations, hosted | Price grows with monthly active users and enterprise features (SAML/enterprise connections are on higher tiers); data hosted by vendor; vendor lock-in for rules/actions |
| **Okta Workforce / CIC** | SaaS | Enterprise-grade, huge integration catalogue | Priced for enterprises; workforce-oriented; overkill and costly for a growing SaaS family |
| **Zitadel** | Open source (Go) / cloud | Modern, multi-tenant by design, good B2B features | Go stack; less control over custom approval/licence flows; smaller ecosystem |
| **Authentik** | Open source (Python) | Flexible flows, OIDC/SAML/LDAP outpost | Python stack; some features in paid edition; generic admin UX |
| **Ory (Hydra/Kratos)** | Open source (Go), headless | Very secure, certified, API-first | You build all UIs yourself anyway; several services to operate |
| **AWS Cognito** | Cloud service | Cheap at scale, AWS-integrated | Tied to AWS; limited customisation; weaker admin UX and SAML IdP features |
| **Clerk / Stytch / similar** | SaaS (developer-focused) | Beautiful drop-in UI, fast start | Per-user pricing; B2C/B2B-startup focus; limited LDAP/SAML IdP depth; data outside our control |

## 2. Where SampGuard is better for us

1. **Built around our business process, not just login.**
   Website sign-up → verification → approval queue → workspace + apps + seats → activation → Super Workspace is a *first-class flow*. In other tools this is custom glue code on top.
2. **Entitlements are part of the product.**
   "Which company bought which Sampledge app, how many seats, which role" is enforced at login and carried in tokens. Generic IdPs only know "user can log in"; licence logic usually lives elsewhere.
3. **One console for our whole product family.**
   Overview of every app, user, workspace, login method and audit trail — designed for our Support/Sales teams, not only for engineers.
4. **Add an app in minutes, no vendor tickets.**
   "+ Add Application" + our own SDKs tuned to our stack (Express/React). Same pattern for every future Samp* product.
5. **Same stack as our team (Node 24, Express, React + Vite, MongoDB).**
   No Java/Go expertise required to maintain or extend it; one hiring profile.
6. **Predictable cost.**
   Infrastructure cost only — no per-monthly-active-user bill that grows as Sampledge grows, and no paywall on SAML/LDAP/enterprise connections.
7. **Data ownership & residency.**
   User identities stay in our infrastructure (India-hosted if required) — useful for DPDP/GDPR conversations and for our ISO 27001 posture.
8. **Branding and UX control.**
   Login and Super Workspace look and feel like Sampledge, per app, without template-language hacks.
9. **Pluggable everything.**
   Connector interface lets us add any method (SAML, OIDC, LDAP, WhatsApp OTP, passkeys, future standards) without touching core flows.
10. **Sellable asset.**
    Later, SampGuard can itself be offered to clients (e.g. "SSO for your research panel") — not possible when we rent identity from a vendor.

## 3. Where established tools are stronger (honest view)

| Area | Reality | How we close the gap |
|---|---|---|
| Battle-testing | Keycloak/Auth0/Okta have years of production hardening | Use **OpenID-Certified `oidc-provider`** and vetted SAML/LDAP libraries — we build *product* around a certified core, not crypto from scratch; external pen-test before GA |
| Breadth of integrations | Okta/Auth0 have thousands of pre-built app integrations | We need only our apps + standard protocols; add templates as needed |
| Operational burden | SaaS removes ops work | HA design, monitoring, runbooks, backups (see NFR) — this is a real ongoing cost |
| Time to first login | SaaS: hours | ~4–5 weeks to first production-grade login (M0–M1) |
| Compliance certifications of the IdP itself | Vendors hold SOC 2 etc. | Covered under our ISO 27001 scope; audit evidence built in |

## 4. Recommendation

Build **SampGuard** as our own product layer **on top of a certified open-source OIDC core** (`oidc-provider`), with SAML/LDAP via maintained libraries. This gives the business-specific features (onboarding, approvals, entitlements, Super Workspace, single console) that off-the-shelf tools lack, while not reinventing security-critical protocol code.

**Fallback option:** if time-to-market becomes the overriding priority, run **Keycloak** as the protocol engine behind our own Console and Super Workspace. The console, onboarding and entitlement design in these docs remains valid; only the core engine changes.
