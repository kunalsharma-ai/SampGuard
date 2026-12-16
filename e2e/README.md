# SampGuard end-to-end tests (Cypress)

Black-box tests: they drive a **running** SampGuard stack through its browser pages, `/oidc` and `/api/v1`, like a real user, an app and an administrator would. They do not import server code.

## What is covered

| Spec | Area |
|---|---|
| 01 health-config | health, public config, discovery + JWKS, JSON 404 / bad JSON, `/admin` → sign-in |
| 02 signin-password | sign-in page (UI) and API: wrong password, unknown user (uniform error), disabled / pending users, validation, `METHOD_DISABLED`, interaction reuse |
| 03 signin-page-states | expired links, XSS in query parameters, 404, bad `/callback`, deep-link refresh, security headers |
| 04 signup-activation | sign-up (UI + API), honeypot, no account enumeration, activation token rules (single use, weak passwords), invite, resend |
| 05 social-login | mock OpenID Connect provider: sign-up/return, PKCE/state/nonce, cancel, provider errors, bad ID tokens (nonce, aud, iss, expiry, signature), state replay, ticket / login-CSRF, `kc_idp_hint`, provider list, admin config |
| 06 account-linking | verified vs unverified e-mail, `trustEmail`, takeover protection, disabled users, unlinking, `LAST_LOGIN`, `BUILT_IN`, `LAST_METHOD` |
| 07 access-policy | restricted / open apps, request → approve → revoke → remove, roles in tokens, app status, `NOT_ADMIN`, built-in clients, sign-in page "No access" |
| 08 oidc-protocol | redirect_uri exactness, PKCE required, no implicit / password grant, code single use, token rules, refresh rotation, introspection / revocation, SSO and prompts, logout, machine + SPA clients |
| 09 workspace | home tiles, admin link, sign-out, change password, `/me` API |
| 10 console-ui | console access, navigation, add application, login methods, invite, disable / enable, IP block form, audit |
| 11 admin-api-authz | no / bad / foreign / tampered tokens, role matrix (viewer / admin / super admin), immediate role changes |
| 12 applications-providers-api | applications and login-methods API: validation, secrets shown once, rotation, public clients, reorder, test button |
| 13 users-api | list filters, detail, edit, invite, disable / sessions, app access, audit |
| 14 ip-blocking | rule validation, life cycle, enforcement per user / range, lock-out protection, recent IPs |
| 15 security | CORS, IP spoofing, cookie flags, headers, injection, body size, secrets in responses |
| 16 rate-limits | per-e-mail lock-out, per-IP limit, sign-up and activation limits |

Not covered (needs real third-party accounts): the actual Google / Microsoft / LinkedIn / Apple / Facebook / GitHub / X / Zoho services. The generic OpenID Connect path is tested against a mock provider; the per-vendor URL and profile mapping is covered by the server's unit tests.

## How it works

```
 cypress ──http://localhost:8080──► gateway (nginx) ──► server / console / workspace ─► mongo, redis, nats
    │                                                     │ SMTP                   │ https (trusts the test CA)
    ├── http://mailpit:8025  (reads mails)                ▼                        ▼
    └── http://mock-idp:9080 (controls the fake IdP)   mailpit                  mock-idp :9443
```

* `compose.e2e.yaml` adds `mailpit` (catches all e-mail), `mock-idp` (a tiny OpenID Connect provider, `e2e/mock-idp/server.mjs`, no dependencies), a one-shot `certs` job (throw-away CA the server trusts through `NODE_EXTRA_CA_CERTS`), and the `cypress` job. Cypress shares the gateway's network namespace, so the browser sees `http://localhost:8080` — a *secure context*, which PKCE in the web apps needs.
* The stack runs with `APP_ENV=development` (cookies are `secure` only in production, so plain HTTP works) and `PUBLIC_URL=http://localhost:8080`, which must equal Cypress `baseUrl`.
* Tests create their own data through the real Admin API (unique names per run) and never depend on each other. The bootstrap super admin (`BOOTSTRAP_ADMIN_*`) is the only pre-existing account used.
* Protocol and policy cases use plain HTTP requests (`cy.request`) for speed and precision; the important journeys run in the browser.

## Run it (Docker)

```bash
docker network create publicweb || true            # once; the gateway joins it
cp e2e/e2e.env.example e2e/.env.e2e                # then fill in MASTER_KEY and COOKIE_SECRETS (openssl rand -base64 32)
alias dc='docker compose --env-file e2e/.env.e2e -f compose.yaml -f compose.e2e.yaml'

dc up -d --build --wait                            # stack + mailpit + mock-idp
dc run --rm cypress                                # all specs, headless
CYPRESS_ARGS='--spec cypress/e2e/05-*.cy.ts' dc run --rm cypress   # one spec
dc down -v                                         # remove everything, including the test database
```

Use a **throw-away** stack. The suite creates users, apps and login methods and lifts rate limits; never point it at production.

## Run it from your machine (interactive)

With the stack up as above, and ports reachable (e.g. temporarily publish the gateway port in your own override):

```bash
cd e2e && npm ci
export CYPRESS_BASE_URL=http://localhost:8080 \
  E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... \
  E2E_MAILPIT_URL=http://localhost:8025 E2E_IDP_CONTROL_URL=http://localhost:9080 \
  E2E_IDP_ISSUER=https://mock-idp:9443 \
  E2E_REDIS_URL=redis://:PASSWORD@localhost:6379
npx cypress open
```

`E2E_IDP_ISSUER` must be the address the **server** uses to reach the mock provider (`https://mock-idp:9443`), not the one your machine uses.

## Settings (environment)

| Variable | Meaning |
|---|---|
| `CYPRESS_BASE_URL` | Browser-facing URL of the stack = `PUBLIC_URL` (default `http://localhost:8080`) |
| `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD` | The bootstrap super admin |
| `E2E_MAILPIT_URL` | Mailpit API (default `http://mailpit:8025`) |
| `E2E_IDP_CONTROL_URL`, `E2E_IDP_ISSUER`, `E2E_IDP_CLIENT_ID`, `E2E_IDP_CLIENT_SECRET` | Mock provider |
| `E2E_REDIS_URL` | Lets the suite reset rate-limit counters between tests. Without it, `16-rate-limits` is skipped and other specs may hit limits |

## Rules for writing new tests

* Make your own data (`createApp`, `createActiveUser`, `uniqEmail`); never reuse another test's.
* Never create a rule with scope `all` that matches the runner's own IP — it would lock out the whole suite (use `203.0.113.x` for creation-only checks).
* Assert both the status **and** the error `code`; error messages may be reworded.
* Never log or assert on real secrets; tests use throw-away values.
* No `data-testid`s exist: select by label / visible text (`cy.field('Email')`).

## Known limits

* Written against the code of this repository; the specs were type-checked (`npm run typecheck`) but need a live stack to run. Check the first run's failures against the application code before assuming either side is wrong.
* The Cypress image and Mailpit image versions are pinned in `compose.e2e.yaml`; update them together with `e2e/package.json`.
