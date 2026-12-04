# Functional Requirements Document (FRD) — SampGuard

Version 0.1 · 3 Dec 2026 · Related: [PRD](01-PRD.md) · [NFR](03-NFR.md)

Priority: **M** = Must (v1), **S** = Should (v1 if time), **C** = Could (later).
IDs are stable and referenced by tests and milestones.

---

## 1. Core domain model

| Entity | Description | Key fields |
|---|---|---|
| **User** | A person's identity | id, email (unique), phone, name, status (pending/active/locked/disabled), emailVerified, mfa factors, passkeys, createdAt, lastLoginAt |
| **Workspace** | A client company / tenant | id, name, slug, country, plan, status, owner(s), allowed login methods, enterprise connections, domains |
| **Membership** | User ↔ Workspace | userId, workspaceId, workspaceRole (owner/admin/member) |
| **Application** | A connected app (client) | id, name, slug, logo, launchUrl, protocol (oidc/saml/ldap-proxy), clientId, clientSecret (hashed/encrypted), redirectUris, postLogoutUris, scopes, roles[], status |
| **Entitlement** | Access grant | workspaceId, applicationId, userId (optional = all members), role(s), seats, validFrom/To, source (manual/billing/scim) |
| **Connection** | A login method instance | type (password, email-otp, google, microsoft, linkedin, apple, passkey, saml, oidc, ldap), config (encrypted), scope (global/workspace/app), enabled |
| **Registration** | Website sign-up request | form data, status (new/verified/approved/rejected/needs-info), reviewer, notes |
| **Session** | SSO session | userId, device, IP, geo, createdAt, lastSeen, apps signed into |
| **AuditEvent** | Immutable log | actor, action, target, ip, userAgent, result, timestamp |
| **AdminUser** | Console operator | links to User + console role |

---

## 2. Authentication & protocols

### 2.1 OpenID Connect / OAuth 2.1
| ID | Requirement | P |
|---|---|---|
| FR-AUTH-01 | Expose OIDC discovery (`/.well-known/openid-configuration`) and JWKS (`/jwks`). | M |
| FR-AUTH-02 | Support Authorization Code flow with **PKCE mandatory** for public clients and recommended for confidential clients. | M |
| FR-AUTH-03 | Support Client Credentials flow for machine-to-machine (app backend ↔ app backend). | M |
| FR-AUTH-04 | Issue ID token (JWT, RS256/ES256), access token (JWT or opaque, per app), refresh token with **rotation and reuse detection**. | M |
| FR-AUTH-05 | Standard + custom claims: `sub`, `email`, `name`, `workspace_id`, `workspace_role`, `app_roles`, `entitlements`, `amr`, `acr`. | M |
| FR-AUTH-06 | Token introspection (RFC 7662) and revocation (RFC 7009) endpoints. | M |
| FR-AUTH-07 | UserInfo endpoint. | M |
| FR-AUTH-08 | RP-initiated logout, front-channel and back-channel logout to all apps in the session. | M |
| FR-AUTH-09 | Signing-key rotation with overlap period; old keys remain in JWKS until expired tokens lapse. | M |
| FR-AUTH-10 | Device Authorization Grant (for CLI/TV-type clients). | C |
| FR-AUTH-11 | Pushed Authorization Requests (PAR) and DPoP for high-security apps. | C |
| FR-AUTH-12 | Implicit and password (ROPC) grants are **not** supported. | M |

### 2.2 SAML 2.0
| ID | Requirement | P |
|---|---|---|
| FR-SAML-01 | Act as **SAML IdP** for applications that require SAML: metadata endpoint, SP-initiated and IdP-initiated SSO, signed assertions, configurable NameID and attribute mapping. | S |
| FR-SAML-02 | Act as **SAML SP** (inbound federation) so a workspace can log in through its corporate IdP (Entra ID, Okta, Google Workspace, ADFS). | M (M5) |
| FR-SAML-03 | Upload/parse IdP metadata XML or URL; certificate expiry warnings 30/7/1 days before. | M (M5) |
| FR-SAML-04 | Single Logout (SLO) where the partner supports it. | S |
| FR-SAML-05 | Reject unsigned responses, enforce audience, recipient, time windows; protect against XML signature wrapping. | M (M5) |

### 2.3 LDAP / Active Directory
| ID | Requirement | P |
|---|---|---|
| FR-LDAP-01 | Per-workspace LDAP/AD connection (LDAPS / StartTLS only): host, port, base DN, bind DN, user filter, attribute mapping. | M (M5) |
| FR-LDAP-02 | Authenticate users by LDAP bind; create/update local profile Just-in-Time. | M (M5) |
| FR-LDAP-03 | Scheduled attribute & group sync; map LDAP groups → app roles. | S |
| FR-LDAP-04 | Test-connection button with clear diagnostics. | M (M5) |
| FR-LDAP-05 | On-prem connector agent for directories not reachable from the internet (outbound-only tunnel). | C |
| FR-LDAP-06 | LDAP **server** façade (read-only) for legacy apps that can only bind to LDAP. | C |

### 2.4 Login methods (connections)
| ID | Requirement | P |
|---|---|---|
| FR-LM-01 | Email + password (Argon2id; breach-list check; configurable policy). | M |
| FR-LM-02 | Email OTP / magic link (passwordless). | M |
| FR-LM-03 | Social: Google, Microsoft. | M |
| FR-LM-04 | Social: LinkedIn, Apple. | S |
| FR-LM-05 | Passkeys / WebAuthn (platform and roaming authenticators). | S |
| FR-LM-06 | Mobile OTP via SMS / WhatsApp (provider-pluggable). | C |
| FR-LM-07 | Enterprise OIDC federation per workspace (any OIDC IdP). | M (M5) |
| FR-LM-08 | **Home-realm discovery**: user enters email → domain routes them to their company IdP automatically. | M (M5) |
| FR-LM-09 | Account linking: same verified email across methods maps to one User (with confirmation). | M |
| FR-LM-10 | Every method can be enabled/disabled **globally, per workspace and per application**; most restrictive wins. | M |
| FR-LM-11 | New login methods are added as **connector plugins** implementing a common interface (`authenticate`, `getProfile`, `configSchema`) without touching core flows. | M |

### 2.5 Multi-factor authentication
| ID | Requirement | P |
|---|---|---|
| FR-MFA-01 | TOTP authenticator apps. | M |
| FR-MFA-02 | Passkey as second factor or passwordless. | S |
| FR-MFA-03 | Email OTP as fallback factor. | M |
| FR-MFA-04 | Recovery codes (10, single-use). | M |
| FR-MFA-05 | Policies: MFA required for all / admins only / per app / per workspace; step-up MFA for sensitive apps (e.g. Talk2Tax). | M |
| FR-MFA-06 | "Remember this device" for N days (configurable). | S |

### 2.6 Sessions & security controls
| ID | Requirement | P |
|---|---|---|
| FR-SEC-01 | Progressive delays and account lockout after configurable failed attempts; IP-based rate limiting. | M |
| FR-SEC-02 | CAPTCHA / bot challenge after suspicious attempts and on public forms. | M |
| FR-SEC-03 | New-device / new-country login email alerts. | S |
| FR-SEC-04 | User and admin can view and revoke active sessions; revocation propagates to apps via back-channel logout. | M |
| FR-SEC-05 | Idle timeout and absolute session lifetime, configurable per app. | M |
| FR-SEC-06 | IP allow-list per workspace (enterprise). | C |
| FR-SEC-07 | **Global IP block**: admins block single IPs or CIDR ranges (IPv4/IPv6) for everyone; blocked IPs cannot open SampGuard's sign-in or other browser-facing pages. Optional expiry; lifting keeps the rule for audit. | M |
| FR-SEC-08 | **User IP block**: admins block IPs/ranges for **one user or many users at once** (from the IP blocking page, a user's page, or by selecting users in the list); blocked users cannot sign in or reuse an SSO session from those IPs; optional "sign out everywhere now"; recent sign-in IPs suggested. | M |

---

## 3. Application registry ("add more applications")

| ID | Requirement | P |
|---|---|---|
| FR-APP-01 | "+ Add Application" wizard: name, slug, logo, description, launch URL, protocol (OIDC/SAML), app type (web / SPA / mobile / machine). | M |
| FR-APP-02 | Auto-generate Client ID and Client Secret; secret shown **once**, stored hashed; regenerate with grace period. | M |
| FR-APP-03 | Configure redirect URIs, post-logout URIs, allowed origins (CORS), scopes, token lifetimes, token format. | M |
| FR-APP-04 | Define app-specific **roles** (e.g. SampBidx: Admin, Bid Manager, Viewer) used in entitlements and token claims. | M |
| FR-APP-05 | Per-app login method overrides and MFA policy. | M |
| FR-APP-06 | Integration panel shows ready-to-copy snippets (Node/Express, React, generic OIDC, SAML metadata). | M |
| FR-APP-07 | App status: draft / active / maintenance / retired. Retired apps disappear from Super Workspace. | M |
| FR-APP-08 | Webhook endpoint per app for provisioning events. | S |
| FR-APP-09 | Pre-registered on install: SampForce, SampBidx, SampCrew, SampCode, SampConnect, SampTrek, SampAudience, Talk2Tax. | M |
| FR-APP-10 | Sandbox mode: separate test clients that don't affect production users. | S |

---

## 4. Users, workspaces & entitlements

| ID | Requirement | P |
|---|---|---|
| FR-USR-01 | Admin can create, edit, disable, delete (GDPR/DPDP erase) users. | M |
| FR-USR-02 | Admin can trigger password reset / MFA reset / force logout; **cannot view passwords**. | M |
| FR-USR-03 | Bulk import users (CSV) with existing password hashes (bcrypt, PBKDF2, Argon2) for migration; lazy re-hash to Argon2id. | S |
| FR-WS-01 | Create workspaces; a user may belong to several (workspace switcher). | M |
| FR-WS-02 | Workspace Owner can invite members, assign app access within purchased seats, remove members. | M |
| FR-WS-03 | Verified domains per workspace (DNS TXT) to enable home-realm discovery and auto-join. | S |
| FR-ENT-01 | Grant/revoke app access + role per workspace and per user. | M |
| FR-ENT-02 | Seats/licence limits per app per workspace; warnings when exceeded. | M |
| FR-ENT-03 | Entitlements can be set by billing webhook (Razorpay/Stripe plan → apps). | S |
| FR-ENT-04 | Authorization is enforced at login: a user without entitlement for app X gets a friendly "no access – request access" page, not a token. | M |
| FR-ENT-05 | "Request access" from Super Workspace → notification to Workspace Owner/admin. | S |

---

## 5. Website onboarding & approval

| ID | Requirement | P |
|---|---|---|
| FR-REG-01 | Public `POST /api/v1/registrations` endpoint + embeddable React form for sampledge.com. | M |
| FR-REG-02 | Fields (configurable in console): full name, work email, phone, company, country, industry, company size, apps of interest, message, consent checkboxes. | M |
| FR-REG-03 | Spam protection: honeypot, rate limit, CAPTCHA, disposable-email block. | M |
| FR-REG-04 | Email verification link before the request is shown as "Verified". | M |
| FR-REG-05 | Approval queue in console: filter, view, approve, reject (with reason), request more info, merge with existing workspace. | M |
| FR-REG-06 | On approval: create/attach workspace, user (owner), entitlements, send **activation email** (set password or choose social/SSO). Link valid 72 h, single use. | M |
| FR-REG-07 | Auto-approval rules (e.g. by plan, country, verified business domain). | S |
| FR-REG-08 | Forward registration as a lead to SampForce via webhook. | S |
| FR-REG-09 | Applicant receives status emails (received, approved, rejected, need info). | M |
| FR-REG-10 | Admin-created accounts (without website) follow the same activation flow; **no plaintext passwords emailed**. | M |

---

## 6. Admin Console

| ID | Requirement | P |
|---|---|---|
| FR-CON-01 | **Overview dashboard**: totals (users, workspaces, apps), pending approvals, logins today/7d/30d per app, active sessions, failed-login trend, MFA adoption, alerts (cert expiry, lockouts, unusual activity). | M |
| FR-CON-02 | Global search (user, email, workspace, app, client ID). | M |
| FR-CON-03 | User 360 page: profile, workspaces, apps & roles, login methods, MFA, sessions, recent audit events. | M |
| FR-CON-04 | Application 360 page: config, credentials, users with access, login stats, recent errors. | M |
| FR-CON-05 | Login Methods page: enable/disable, configure, test each connection. | M |
| FR-CON-06 | Policies: password, MFA, session, lockout, registration. | M |
| FR-CON-07 | Branding: logo, colours, login page text per brand/app; email templates (EN first; i18n-ready). | M |
| FR-CON-08 | Console RBAC: Super Admin, Security Admin, Support Admin, Read-only/Sales. Sensitive actions require re-auth + MFA. | M |
| FR-CON-09 | Audit log viewer with filters and CSV export; console actions are themselves audited. | M |
| FR-CON-10 | Integration settings (SMTP, SMS, CAPTCHA, billing webhooks) managed in console, secrets encrypted at rest. | M |
| FR-CON-11 | Reports: active users per app, dormant accounts, seat utilisation. | S |

---

## 7. Super Workspace (end-user portal)

| ID | Requirement | P |
|---|---|---|
| FR-WSP-01 | App launcher showing only entitled apps; one-click SSO launch. | M |
| FR-WSP-02 | Workspace switcher for multi-workspace users. | M |
| FR-WSP-03 | Profile, change password, MFA setup, passkeys, recovery codes. | M |
| FR-WSP-04 | Active sessions & devices, sign out everywhere. | M |
| FR-WSP-05 | Workspace Owner area: members, invites, app seats, company SSO setup (SAML/OIDC/LDAP) for their workspace. | M (owners) / M5 (SSO) |
| FR-WSP-06 | Responsive (desktop, tablet, mobile); accessible (WCAG 2.1 AA). | M |
| FR-WSP-07 | Request access to additional apps. | S |

---

## 8. Provisioning & integration

| ID | Requirement | P |
|---|---|---|
| FR-PRV-01 | SCIM 2.0 server (`/scim/v2/Users`, `/Groups`) per workspace with bearer token. | S (M5) |
| FR-PRV-02 | Outbound webhooks (signed HMAC): user.created/updated/disabled, entitlement.granted/revoked, session.revoked. | M |
| FR-PRV-03 | Admin REST API (`/api/v1/admin/*`) with scoped API keys; OpenAPI 3.1 spec published. | M |
| FR-PRV-04 | SDKs: `@sampledge/sampguard-express` (session, token validation, role guard) and `@sampledge/sampguard-react` (login, logout, user hook). | M |

---

## 9. Notifications
| ID | Requirement | P |
|---|---|---|
| FR-NOT-01 | Transactional emails: verify email, activation, password reset, OTP, new-device alert, MFA changed, approval status. | M |
| FR-NOT-02 | Provider-pluggable email (SMTP/SES/Zoho) and SMS/WhatsApp. | M / C |
| FR-NOT-03 | Templates editable in console with preview and test-send. | M |

---

## 10. Acceptance (examples)
- **AC-1 (SSO):** Given a user logged into SampForce, when they open SampBidx (entitled), they reach the SampBidx dashboard without entering credentials.
- **AC-2 (No entitlement):** Given a user without SampCrew access, when they try to open SampCrew, they see "You don't have access" with "Request access" and **no token is issued**.
- **AC-3 (Approval):** Given a verified website registration, when an admin approves it with SampBidx + SampTrek, then a workspace, owner user and 2 entitlements are created and an activation email is sent within 60 s.
- **AC-4 (Disable):** When an admin disables a user, all of the user's sessions and refresh tokens are revoked and every app receives a back-channel logout within 60 s.
- **AC-5 (New app):** An admin adds "SampNext" via the wizard; a developer connects a sample Express app using the generated credentials and logs in successfully without any change to SampGuard code.
