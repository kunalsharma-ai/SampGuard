# Use Cases — SampGuard

Version 0.1 · 3 Dec 2026 · Related: [FRD](02-FRD.md) · [Sequence Diagrams](05-sequence-diagrams.md)

## 1. Actors

| Actor | Type | Description |
|---|---|---|
| Visitor | Primary | Prospect on sampledge.com |
| End User | Primary | Client employee using Sampledge apps |
| Workspace Owner | Primary | Admin at a client company |
| Support Admin | Primary | Internal ops — approvals, resets |
| Super Admin | Primary | Internal — full control |
| Developer | Primary | Connects an app |
| Sampledge App | System | SampForce, SampBidx, SampCrew, … (OIDC/SAML client) |
| Corporate IdP | External system | Client's Entra ID / Okta / Google Workspace (SAML/OIDC) |
| LDAP / AD | External system | Client's directory |
| Social Provider | External system | Google, Microsoft, LinkedIn, Apple |
| Email / SMS Provider | External system | Delivers OTPs and notifications |
| Billing (Razorpay/Stripe) | External system | Sends plan/licence events |

## 2. Use-case diagram

```mermaid
flowchart LR
  V([Visitor])
  U([End User])
  O([Workspace Owner])
  SA([Support Admin])
  SU([Super Admin])
  D([Developer])
  APP[[Sampledge App]]
  IDP[[Corporate IdP / LDAP]]

  subgraph SG[SampGuard]
    UC1(UC-01 Register on website)
    UC2(UC-02 Approve registration)
    UC3(UC-03 Activate account)
    UC4(UC-04 Log in)
    UC5(UC-05 SSO into another app)
    UC6(UC-06 Log out everywhere)
    UC7(UC-07 Set up MFA / passkey)
    UC8(UC-08 Reset password)
    UC9(UC-09 Add application)
    UC10(UC-10 Manage entitlements)
    UC11(UC-11 Invite workspace members)
    UC12(UC-12 Configure enterprise SSO SAML/OIDC)
    UC13(UC-13 Configure LDAP/AD)
    UC14(UC-14 Configure login methods)
    UC15(UC-15 View overview & audit)
    UC16(UC-16 Disable user / revoke access)
    UC17(UC-17 Provision via SCIM)
    UC18(UC-18 Launch app from Super Workspace)
  end

  V --> UC1
  SA --> UC2
  U --> UC3 & UC4 & UC5 & UC6 & UC7 & UC8 & UC18
  O --> UC10 & UC11 & UC12 & UC13 & UC16
  SU --> UC9 & UC10 & UC14 & UC15 & UC16
  SA --> UC15 & UC16
  D --> UC9
  APP --> UC4 & UC5
  IDP --> UC12 & UC13 & UC17
```

## 3. Use-case specifications

### UC-01 Register on website
- **Actor:** Visitor · **Trigger:** Clicks "Get started" on sampledge.com
- **Pre:** Registration enabled.
- **Main flow:**
  1. Visitor fills the form (name, work email, phone, company, country, industry, size, apps of interest, consent).
  2. System validates, runs spam checks, stores Registration = `new`.
  3. System emails a verification link; visitor clicks → `verified`.
  4. System notifies Support Admins; applicant gets "We've received your request".
  5. (Optional) Lead forwarded to SampForce.
- **Alternate:** A1 — email already belongs to an active user → show "You already have an account – sign in"; no duplicate. A2 — auto-approval rule matches → continue at UC-02 step 4 automatically.
- **Post:** Registration visible in approval queue.
- **FR:** FR-REG-01…09

### UC-02 Approve registration
- **Actor:** Support Admin
- **Main flow:**
  1. Opens Approval Queue, selects a verified registration.
  2. Reviews details; optionally matches to an existing workspace.
  3. Chooses plan, apps, roles, seats.
  4. Clicks **Approve** → system creates Workspace, Owner user (status `pending-activation`), Entitlements.
  5. Activation email sent; audit event recorded.
- **Alternate:** Reject (reason emailed) · Request more info (email with reply link).
- **FR:** FR-REG-05…07, FR-ENT-01

### UC-03 Activate account
- **Actor:** End User (owner)
- **Main flow:** Clicks activation link (72 h, single use) → chooses *Set password* or *Continue with Google/Microsoft* → optional MFA prompt → lands in Super Workspace.
- **Alternate:** Link expired → request a new link.
- **FR:** FR-REG-06, FR-LM-01/03, FR-MFA-01

### UC-04 Log in (from an app)
- **Actor:** End User, Sampledge App
- **Main flow:**
  1. User opens SampForce; app has no session → redirects to SampGuard `/authorize` (Code + PKCE).
  2. User enters email → home-realm discovery decides method (password / OTP / social / corporate IdP / LDAP).
  3. User authenticates; MFA if policy requires.
  4. System checks **entitlement** for SampForce.
  5. Redirect back with code → app exchanges code for tokens → user is in.
- **Alternate:** A1 no entitlement → "No access" page + request access. A2 locked account → message + support path. A3 wrong password N times → lockout/CAPTCHA.
- **FR:** FR-AUTH-02/04/05, FR-LM-08, FR-ENT-04, FR-MFA-05

### UC-05 SSO into another app
- User already has a SampGuard session; opens SampBidx → redirect → session found → entitlement OK → redirected back immediately (no prompt). Step-up MFA if SampBidx policy requires stronger `acr`.

### UC-06 Log out everywhere
- User clicks *Sign out* in any app or in Super Workspace → RP-initiated logout → IdP ends session → back-channel logout sent to all apps in the session → refresh tokens revoked.

### UC-07 Set up MFA / passkey
- From Super Workspace security page: add TOTP (scan QR, confirm code), add passkey (WebAuthn ceremony), download recovery codes. Audit + email notification.

### UC-08 Reset password
- "Forgot password" → email → single-use link (30 min) → new password (policy + breach check) → all other sessions revoked → notification email. Uniform response whether or not the email exists.

### UC-09 Add application
- **Actor:** Super Admin / Developer (with permission)
- **Main flow:** Console → Applications → **+ Add Application** → name, logo, type, protocol, URLs, redirect URIs, roles → Save → Client ID + Secret displayed once → integration snippets shown → app status `draft` → test with sandbox user → set `active` → appears in Super Workspace for entitled users.
- **Post:** No code change to SampGuard.
- **FR:** FR-APP-01…10

### UC-10 Manage entitlements
- Admin or Workspace Owner grants/revokes app access and role per user or for the whole workspace, within seat limits. Revocation takes effect at next token refresh (≤ 10 min) or immediately via back-channel logout if "revoke now" is chosen.

### UC-11 Invite workspace members
- Owner enters emails + apps + roles → invitations sent → invitee accepts → activation (UC-03). Auto-join allowed for verified domains if enabled.

### UC-12 Configure enterprise SSO (SAML / OIDC)
- **Actor:** Workspace Owner (with Support assistance)
- **Main flow:** Workspace → Security → *Add company login* → choose SAML or OIDC → SampGuard shows its SP metadata / redirect URI → owner uploads IdP metadata or enters issuer/client details → attribute mapping → **Test connection** → verify email domain → enable (optionally enforce: password login disabled for that domain).
- **FR:** FR-SAML-02/03, FR-LM-07/08, FR-WS-03

### UC-13 Configure LDAP / AD
- Owner enters LDAPS host, base DN, bind DN/password, user filter, attribute & group mapping → Test → Enable. Users of that domain authenticate via LDAP bind; profiles created JIT; groups mapped to app roles.

### UC-14 Configure login methods
- Super Admin enables/disables methods globally; sets per-app and per-workspace overrides; configures social provider client IDs; sets MFA and password policies.

### UC-15 View overview & audit
- Dashboard KPIs; drill-down per app/user/workspace; audit log search and CSV export.

### UC-16 Disable user / revoke access
- Admin or Owner disables user → sessions and refresh tokens revoked → back-channel logout → webhook `user.disabled` to apps → audit.

### UC-17 Provision via SCIM
- Client's IdP pushes create/update/deactivate to `/scim/v2` → SampGuard applies changes to the workspace → entitlements from group mapping → webhooks to apps.

### UC-18 Launch app from Super Workspace
- User sees tiles for entitled apps → clicks tile → IdP-initiated launch (OIDC login with `login_hint` or SAML IdP-initiated) → app opens signed in.
