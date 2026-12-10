# Providers & Consumers — SampGuard v0.2 scope

Version 0.2 · 10 Dec 2026 · Related: [Implementation Status](10-implementation-status.md) · [Developer Guide](09-developer-guide.md)

This page is the **current scope**. Where older documents (PRD, FRD, use cases, v0.1 status) talk about workspaces, companies, registration approvals, B2B/B2C or MADP-specific features, this page wins.

## 1. What SampGuard manages

| Thing | Console page | What it is |
|---|---|---|
| **Providers** | Login methods | Ways to sign in: Email & password, Google, Microsoft, LinkedIn, Apple, Facebook, GitHub, X, Zoho, any OpenID Connect company login. On/off, button text, order, credentials, "may create new accounts". |
| **Consumers** | Applications | Every app that signs people in (SampForce, SampBidx, MADP, …): an OIDC client with redirect URIs, roles, **access policy** and **which login methods it shows**. |
| **Users** | Users | One identity per person (email), linked social logins, per-app access and roles. |
| **Admins** | Admins | Users with a console role: `super_admin`, `admin`, `viewer`. |

Out of scope (removed in v0.2): workspaces / companies, plans, registration approval queue, entitlements per workspace, B2B/B2C logic, MADP-specific screens. MADP is just one more consumer app; its own business data stays in MADP.

## 2. App access rules

Each app has an **access policy**:

| Policy | Who gets in |
|---|---|
| `restricted` (default) | Only users an admin added to the app. A first sign-in by anyone else creates an **access request** (status `requested`) and shows "waiting for an administrator". Admins approve under Users → filter "Requests" or from the app page. |
| `open` | Anyone who can sign in. A first sign-in records access with the app's **default role**. |

In both cases a user whose access is **revoked** or **expired** is refused, and a **disabled** user is refused everywhere. Access is checked at sign-in, on SSO into another app, on every token issue and every refresh.

Tokens carry `app_roles` (roles in the requesting app). The console itself is the app `sampguard-console`; its roles are the console roles.

## 3. Sign-in flow with a social / company provider

1. The app sends the user to SampGuard (`/oidc/auth`, Authorization Code + PKCE).
2. The sign-in page shows the buttons for the login methods that are **on** and **offered by that app**.
3. The button opens `/api/v1/interaction/<uid>/federated/<key>` → SampGuard redirects to the provider with `state`, `nonce` and PKCE (where supported). These are kept in Redis for 10 minutes and used once.
4. The provider returns to the **callback URL** `https://<your SampGuard host>/api/v1/federation/callback/<key>`. SampGuard exchanges the code, verifies the ID token (signature, issuer, audience, nonce; Microsoft tenant) or reads the profile API.
5. The browser is sent back to `/api/v1/interaction/<uid>/federated/complete` (bound to the same browser by the interaction cookie), access is checked and the app gets its code.

**Account linking** (prevents account takeover):

1. Same provider + same provider user ID → that user.
2. Provider says the email is **verified** and a user has that email → linked to that user.
3. Email not verified but already used → refused with "an account with this email already exists — sign in with your usual method".
4. New email → new user, only if the method allows new accounts.

Verified email per provider: Google, Apple, LinkedIn, GitHub (primary verified email), Zoho never, Facebook never, Microsoft only with the `xms_edov` claim, X only with `confirmed_email`. "Trust email addresses" on a method forces verified — use it only for your own single-tenant company directory.

## 4. Setting up a provider

Console → **Login methods** → *+ Add login method* (added switched off) → *Configure*:

| Provider | Where to create the client | Values |
|---|---|---|
| Google | console.cloud.google.com → APIs & Services → Credentials → OAuth client (Web) | Client ID, secret |
| Microsoft | entra.microsoft.com → App registrations | Client ID, secret, tenant (`common`, `organizations`, `consumers` or your tenant ID) |
| LinkedIn | linkedin.com/developers → app → product "Sign In with LinkedIn using OpenID Connect" | Client ID, secret |
| Apple | developer.apple.com → Services ID + "Sign in with Apple" key | Services ID, Team ID, Key ID, .p8 key contents |
| Facebook | developers.facebook.com → app → Facebook Login | App ID, secret |
| GitHub | github.com/settings/developers → OAuth App | Client ID, secret |
| X | developer.x.com → app → User authentication (OAuth 2.0, confidential) | Client ID, secret |
| Zoho | api-console.zoho.com → Server-based app | Client ID, secret, data centre |
| OpenID Connect | Your IdP (Okta, Keycloak, Google Workspace, …) | Issuer URL, client ID, secret, optional scopes |

In each provider, register the **callback URL** shown on the Configure screen (`/api/v1/federation/callback/<key>`). Then *Test* (checks settings, endpoints and signing keys), then switch it **On**. Finally, on each app, tick the methods it should show (none ticked = all methods that are on).

Secrets are encrypted with AES-256-GCM using `MASTER_KEY` and never returned by the API. Changing `MASTER_KEY` makes stored provider secrets unreadable — re-enter them.

## 5. Admin API (v0.2 changes)

All under `/api/v1/admin`, bearer token from the console.

| Method & path | Role | Purpose |
|---|---|---|
| `GET /providers/catalog` | viewer | Provider types and the fields each needs |
| `GET /providers` | viewer | Methods with callback URL, missing fields, apps that show it (never secrets) |
| `POST /providers` | admin | Add (created off) |
| `PATCH /providers/:key` | admin | Rename, on/off, credentials (secret write-only), settings. Refuses to switch on with missing fields or switch off the last method |
| `POST /providers/reorder` | admin | Button order |
| `POST /providers/:key/test` | admin | Configuration check |
| `DELETE /providers/:key` | super_admin | Delete (not Email & password) |
| `GET/POST/PATCH /applications…` | viewer/admin | Now with `accessPolicy`, `defaultRole`, `enabledProviders`; list shows `users` and `requests` |
| `GET /users?admins=&clientId=&accessStatus=` | viewer | Users with their apps and providers |
| `POST /users` | admin | Invite with apps `[{clientId, roles}]`; `consoleRole` only by super_admin |
| `PUT /users/:id/access/:clientId` | admin | Grant / approve / revoke (`status`, `roles`, `validUntil`) |
| `DELETE /users/:id/access/:clientId` | admin | Remove the access record |
| `DELETE /users/:id/identities/:provider/:subject` | admin | Unlink a social login (refused if it is the user's only way in) |

Removed: `/admin/workspaces*`, `/admin/registrations*`, public `/catalog`, `/registrations`, `/registrations/verify`. Added public: `POST /signup` (name, email; always 202).

Events (NATS): `access.granted`, `access.revoked`, `access.removed` replace `entitlement.*`; `registration.*` removed.

## 6. Migration from v0.1 (automatic on start)

- Console roles: `security_admin`, `support_admin` → `admin`; `read_only` → `viewer`.
- `memberships` removed from users. The old `workspaces`, `registrations` and `entitlements` collections are **left in MongoDB untouched** (not read any more). Back them up and drop them when you are sure. Users who had app access only through a workspace need access added again per app (or set those apps to `open`).
- The Email & password method is created (on, may create accounts). Switch "may create accounts" off if only admins should create users.

## 7. Verified / not verified

Verified in the build environment: server typecheck, lint, build and 51 tests (incl. 16 federation tests with mocked providers and the end-to-end OIDC flow); console and workspace `tsc` + `vite build`.

Not verified: a live run against MongoDB/Redis/NATS, real sign-ins with each provider (needs real client IDs and the public callback URL), and the new console/sign-in pages in a browser against a live server.

## 8. Using SampGuard as a sign-in broker (SampConnect)

Some apps draw their own "Continue with Google" buttons and use SampGuard only as the broker (SampConnect's handover, 10 Dec 2026). SampGuard supports this without Keycloak:

| SampConnect needs | SampGuard |
|---|---|
| Confidential client, `client_secret_basic`, code + PKCE S256, no implicit / ROPC | App type **Web app** (pre-registered as `sampconnect`). Secret shown once, stored hashed |
| Exact redirect URI `https://<sampconnect-domain>/api/v1/auth/social/callback`, post-logout `https://<sampconnect-domain>/login` | Set on the app page, one entry per environment domain |
| Scopes `openid email profile`, RS256 ID token, JWKS | Yes. Discovery: `<issuer>/.well-known/openid-configuration` |
| Claims `sub`, `email`, `email_verified`, `name`, `given_name`, `family_name`, `picture` | Yes. `sub` = SampGuard user ID (stable, never reused). `given_name` / `family_name` only when a provider gave them |
| `identity_provider` claim | Yes: the login-method key (e.g. `google`). Left out for email & password. Survives refresh. Recorded internally as amr `idp:<key>` |
| Provider hint `kc_idp_hint=<alias>` | Yes (`idp_hint` also works). An enabled method offered for the app → straight to that provider; unknown hint → normal sign-in page. If the person already has a SampGuard session, it is reused (single sign-on, like Keycloak) and `identity_provider` names the method of that session |
| Provider list | `GET <SampGuard>/api/v1/federation/providers?client_id=sampconnect` → `{ "providers": [{ "id", "name", "enabled": true, "display_order", "icon"? }] }`. Public, display data only, cached 30 s. No Keycloak service account needed |
| Provider aliases `google`, `linkedin`, `microsoft`, `facebook`, `x`, `apple`, `github` | These are the default keys when the method is added without a custom key |
| Provider consoles register the broker callback | `https://<SampGuard>/api/v1/federation/callback/<key>` (not SampConnect's) |

Set the SampConnect app's access policy to **Open** if anyone may create a SampConnect account, and switch on "New people may create an account" on each provider.

**Differences to tell SampConnect:**
- A provider that shares **no email** (often X, sometimes Facebook) is refused by SampGuard today ("did not share an email address"). SampGuard does not yet ask for an email and code itself.
- SampGuard **links** a social login to an existing SampGuard user when the provider says the email is **verified**. So Google and Microsoft with the same verified email give the **same `sub`**; SampConnect will see one person. Unverified emails are never linked.
- `end_session_endpoint` is on (RP-initiated logout) and back-channel logout is available.
