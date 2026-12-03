# Sequence Diagrams — SampGuard

Version 0.1 · 3 Dec 2026 · Related: [Use Cases](04-use-cases.md)

All diagrams are Mermaid and render on GitHub. `SG` = SampGuard.

---

## 0. High-level architecture

```mermaid
flowchart TB
  subgraph Clients
    WEB[sampledge.com<br/>registration form]
    WSP[Super Workspace<br/>React + Vite]
    CON[Admin Console<br/>React + Vite]
    APPS[SampForce · SampBidx · SampCrew · SampCode<br/>SampConnect · SampTrek · SampAudience · Talk2Tax · future apps]
  end

  subgraph SG[SampGuard backend - Node 24 / Express]
    OIDC[OIDC / OAuth 2.1 core<br/>oidc-provider]
    SAMLIDP[SAML IdP]
    CONN[Connector layer<br/>password · OTP · social · passkey<br/>SAML SP · OIDC fed · LDAP]
    ENT[Entitlement engine]
    REG[Registration & approval]
    ADM[Admin API /api/v1/admin]
    SCIM[SCIM 2.0]
    HOOK[Webhooks & notifications]
    AUD[Audit log]
  end

  DB[(MongoDB replica set)]
  R[(Redis<br/>sessions · rate limits · OTP)]
  EXT[[Google · Microsoft · LinkedIn · Apple<br/>Corporate IdPs · LDAP/AD]]
  MAIL[[Email / SMS / WhatsApp]]
  BILL[[Razorpay / Stripe]]

  WEB --> REG
  CON --> ADM
  WSP --> OIDC
  APPS -- OIDC/OAuth --> OIDC
  APPS -- SAML --> SAMLIDP
  OIDC --> CONN --> EXT
  OIDC --> ENT
  SAMLIDP --> CONN
  REG --> ENT
  BILL --> ENT
  HOOK --> APPS
  HOOK --> MAIL
  SG --> DB
  SG --> R
  ADM --> AUD
```

---

## 1. Website registration → approval → activation

```mermaid
sequenceDiagram
  autonumber
  actor V as Visitor
  participant W as sampledge.com
  participant SG as SampGuard API
  participant M as Email provider
  actor A as Support Admin
  participant C as Admin Console
  participant CRM as SampForce (lead)

  V->>W: Fill registration form
  W->>SG: POST /api/v1/registrations (form + captcha token)
  SG->>SG: Validate, spam checks, rate limit
  SG->>SG: Save Registration(status=new)
  SG->>M: Send verify-email link
  SG-->>W: 202 Accepted
  W-->>V: "Check your inbox"
  V->>SG: Click verify link
  SG->>SG: status=verified
  SG-)CRM: webhook registration.verified (lead)
  SG-)A: Notify: new verified sign-up
  A->>C: Open approval queue
  C->>SG: GET /api/v1/admin/registrations?status=verified
  A->>C: Approve (plan, apps, roles, seats)
  C->>SG: POST /api/v1/admin/registrations/{id}/approve
  SG->>SG: Create Workspace, Owner user (pending-activation), Entitlements
  SG->>SG: Audit event
  SG->>M: Send activation link (72h, single-use)
  V->>SG: Open activation link
  SG-->>V: Choose: set password / Google / Microsoft
  V->>SG: Set password (policy + breach check)
  SG->>SG: Argon2id hash, status=active, start SSO session
  SG-->>V: Redirect to Super Workspace
```

---

## 2. Login to an app — OIDC Authorization Code + PKCE

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant APP as SampForce
  participant SG as SampGuard
  participant R as Redis
  participant DB as MongoDB

  U->>APP: Open app
  APP->>APP: No session → create state, nonce, code_verifier
  APP-->>U: 302 /authorize?client_id&redirect_uri&scope=openid profile email&code_challenge&state&nonce
  U->>SG: GET /authorize
  SG->>R: Look up SSO session (none)
  SG-->>U: Login page (branded for SampForce)
  U->>SG: Enter email
  SG->>DB: Home-realm discovery (domain → method)
  SG-->>U: Show password / OTP / social / company SSO
  U->>SG: Submit password
  SG->>SG: Rate limit + Argon2id verify
  alt MFA required by policy
    SG-->>U: Ask TOTP / passkey
    U->>SG: Provide factor
  end
  SG->>DB: Check entitlement (workspace, SampForce, role)
  alt Not entitled
    SG-->>U: "No access" page + Request access
  else Entitled
    SG->>R: Create SSO session
    SG-->>U: 302 redirect_uri?code&state
    U->>APP: GET /callback?code&state
    APP->>SG: POST /token (code, code_verifier, client auth)
    SG-->>APP: id_token, access_token, refresh_token
    APP->>APP: Validate id_token (JWKS, iss, aud, nonce, exp)
    APP-->>U: Signed in (roles from app_roles claim)
  end
```

---

## 3. Seamless SSO into a second app

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant B as SampBidx
  participant SG as SampGuard
  U->>B: Open SampBidx
  B-->>U: 302 /authorize (PKCE)
  U->>SG: GET /authorize (SSO cookie present)
  SG->>SG: Session valid, check entitlement for SampBidx
  opt App requires stronger acr (step-up)
    SG-->>U: MFA prompt
    U->>SG: Factor
  end
  SG-->>U: 302 callback?code (no login screen)
  U->>B: /callback
  B->>SG: POST /token
  SG-->>B: Tokens
  B-->>U: Signed in
```

---

## 4. Enterprise SSO — SAML 2.0 (client's corporate IdP)

```mermaid
sequenceDiagram
  autonumber
  actor U as User (acme.com)
  participant APP as SampTrek
  participant SG as SampGuard (SAML SP)
  participant IDP as Acme Entra ID / Okta (SAML IdP)
  U->>APP: Open app
  APP-->>U: 302 /authorize
  U->>SG: Enter email user@acme.com
  SG->>SG: Domain acme.com → workspace Acme → SAML connection
  SG-->>U: 302/POST SAML AuthnRequest (signed)
  U->>IDP: AuthnRequest
  IDP-->>U: Corporate login (+ their MFA)
  U->>SG: POST /saml/acs (SAMLResponse)
  SG->>SG: Verify signature, audience, recipient, time, InResponseTo
  SG->>SG: Map attributes → user (JIT create/update), groups → roles
  SG->>SG: Check entitlement, create SSO session
  SG-->>U: 302 SampTrek callback?code
  U->>APP: /callback → token exchange (as in flow 2)
```

---

## 5. Enterprise SSO — OIDC federation (e.g. Google Workspace / Entra ID via OIDC)

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant SG as SampGuard
  participant EXT as Corporate / social OIDC IdP
  U->>SG: Choose "Continue with company login" (or Google/Microsoft)
  SG-->>U: 302 EXT /authorize (state, nonce, PKCE)
  U->>EXT: Authenticate
  EXT-->>U: 302 SG /federation/callback?code
  U->>SG: callback
  SG->>EXT: POST /token
  EXT-->>SG: id_token
  SG->>SG: Validate id_token, link to existing user by verified email or JIT create
  SG->>SG: Entitlement check → continue original app authorization
```

---

## 6. LDAP / Active Directory login

```mermaid
sequenceDiagram
  autonumber
  actor U as User (corp.local)
  participant SG as SampGuard
  participant L as Client LDAP/AD (LDAPS)
  U->>SG: Email + password on login page
  SG->>SG: Domain → workspace → LDAP connection
  SG->>L: Bind as service account (LDAPS)
  SG->>L: Search user by filter (mail=…)
  L-->>SG: User DN + attributes + groups
  SG->>L: Bind as user DN with password
  alt Bind success
    L-->>SG: OK
    SG->>SG: JIT update profile, map groups → app roles
    SG->>SG: MFA (if policy) → entitlement → SSO session
  else Bind fails
    L-->>SG: invalidCredentials
    SG-->>U: Generic "Incorrect email or password"
  end
```

---

## 7. App uses SAML (SampGuard as SAML IdP)

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant SP as Legacy/3rd-party app (SAML SP)
  participant SG as SampGuard (SAML IdP)
  U->>SP: Open app
  SP-->>U: AuthnRequest → SG /saml/idp/sso
  U->>SG: AuthnRequest
  SG->>SG: SSO session? else login (any method)
  SG->>SG: Entitlement check
  SG-->>U: Auto-POST signed SAMLResponse to SP ACS
  U->>SP: SAMLResponse
  SP-->>U: Signed in
```

---

## 8. Logout everywhere (RP-initiated + back-channel)

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant F as SampForce
  participant SG as SampGuard
  participant B as SampBidx
  participant T as SampTrek
  U->>F: Click Sign out
  F-->>U: 302 /session/end?id_token_hint&post_logout_redirect_uri
  U->>SG: End session
  SG->>SG: Destroy SSO session, revoke refresh tokens
  par Back-channel logout
    SG->>F: POST logout_token (JWT)
    SG->>B: POST logout_token
    SG->>T: POST logout_token
  end
  SG-->>U: 302 post_logout_redirect_uri
```

---

## 9. Admin adds a new application

```mermaid
sequenceDiagram
  autonumber
  actor A as Super Admin
  participant C as Admin Console
  participant SG as SampGuard API
  actor D as Developer
  participant N as New App
  A->>C: + Add Application (name, logo, type, URLs, roles)
  C->>SG: POST /api/v1/admin/applications
  SG->>SG: Generate client_id + secret (hash secret), register OIDC client
  SG-->>C: client_id, secret (shown once), snippets
  A->>D: Share credentials securely
  D->>N: npm i @sampledge/sampguard-express, configure env
  N->>SG: Discovery + login test with sandbox user
  SG-->>N: Tokens OK
  A->>C: Set status = active, grant entitlements
  C->>SG: PATCH application + POST entitlements
  Note over SG: App now appears in Super Workspace for entitled users
```

---

## 10. Disable user / revoke access

```mermaid
sequenceDiagram
  autonumber
  actor O as Admin / Workspace Owner
  participant SG as SampGuard
  participant APPS as All connected apps
  O->>SG: Disable user (or SCIM active=false)
  SG->>SG: status=disabled, revoke sessions & refresh tokens
  SG->>APPS: Back-channel logout_token
  SG->>APPS: Webhook user.disabled (HMAC-signed)
  SG->>SG: Audit event
  Note over APPS: Existing access tokens expire ≤ 10 min,<br/>apps may also introspect for instant check
```

---

## 11. Password reset

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant SG as SampGuard
  participant M as Email provider
  U->>SG: Forgot password (email)
  SG->>SG: Rate limit, same response whether or not email exists
  SG->>M: Reset link (30 min, single-use) if user exists
  U->>SG: Open link, enter new password
  SG->>SG: Policy + breach check, Argon2id, revoke other sessions
  SG->>M: "Your password was changed" notice
  SG-->>U: Signed in / redirect to login
```

---

## 12. Billing-driven entitlement (phase 2)

```mermaid
sequenceDiagram
  autonumber
  participant P as Razorpay / Stripe
  participant SG as SampGuard
  participant APPS as Apps
  P->>SG: Webhook subscription.activated (signed)
  SG->>SG: Verify signature, map plan → apps + seats
  SG->>SG: Upsert entitlements for workspace
  SG->>APPS: Webhook entitlement.granted
  P->>SG: Webhook subscription.cancelled
  SG->>SG: Schedule revocation at period end
```
