# AGENTS.md — Instructions for AI coding agents (and humans)

This file tells AI coding agents (Claude Code, Codex, Cursor, Copilot, etc.) how to work in the **SampGuard** repository. Humans should read [`docs/09-developer-guide.md`](docs/09-developer-guide.md) first; this file is the short, strict version.

## 1. What this project is

SampGuard is the **central identity provider (IdP)**. Scope: **providers** (login methods), **consumers** (apps / OIDC clients), **users** (identity + per-app access) and internal **admins** — no companies/workspaces, no B2B/B2C or app-specific business logic. It is the IdP for all Sampledge apps (SampForce, SampBidx, SampCrew, SampCode, SampConnect, SampTrek, SampAudience, Talk2Tax, future apps). It issues OIDC/OAuth 2.1 tokens, federates SAML/OIDC/LDAP/social logins, enforces per-app access (open or restricted apps), and runs the Admin Console and Super Workspace.

**It is security-critical. A bug here can expose every Sampledge app at once.**

Source of truth for requirements: `docs/01-PRD.md`, `docs/02-FRD.md`, `docs/03-NFR.md`. Reference requirement IDs (e.g. `FR-AUTH-02`) in commits, PRs and tests.

## 2. Repository layout

```
server/      Express + TypeScript: OIDC provider, login methods, Admin API (/api/v1)
console/     Admin Console — React + Vite + TypeScript
workspace/   Super Workspace (end-user portal) — React + Vite + TypeScript
sdk/node/    @sampledge/sampguard-express
sdk/react/   @sampledge/sampguard-react
deploy/      gateway nginx config, mongo init script
docs/        PRD, FRD, NFR, use cases, sequence diagrams, milestones, guides, ADRs
compose.yaml       all services (Docker Compose)
compose.dev.yaml   development overlay (source mounts for live reload)
.env.example       every variable Compose needs (placeholders only)
```

No monorepo tooling (no Turbo, Nx, npm/yarn/pnpm workspaces). Each folder has its own `package.json` and `package-lock.json`.

## 3. Stack (do not change without an ADR in `docs/adr/`)

| Concern | Use | Do NOT use |
|---|---|---|
| Runtime | Node.js 24, TypeScript (strict) | plain JS in `server/` |
| HTTP | Express | Fastify/Nest (unless ADR) |
| DB | MongoDB + Mongoose | raw driver for app models |
| Admin CRUD | `express-web-tools` (`CrudController`, `MongooseModel`) — **pinned exact version**, always via `server/src/lib/crud.ts` (new controller per request) | its JWT / bcrypt helpers, a shared `CrudController` instance, `CrudRoutes` |
| OIDC / tokens | `oidc-provider` (panva) | `jsonwebtoken` for issuing user/app tokens, hand-written `/token` or `/authorize` |
| Login methods | Passport.js strategies (local, Google, Microsoft, `@node-saml/passport-saml`, `passport-ldapauth`) or the direct libs listed in the guide | deprecated `ldapjs`, unmaintained strategies |
| Passwords | `argon2` (Argon2id) | bcrypt/bcryptjs for new hashes, MD5/SHA*, reversible encryption |
| Token verification in apps / SDK | `jose` | `jsonwebtoken` `decode()` without verify |
| Sessions, OTP, rate limits | Redis (`ioredis`, `rate-limiter-flexible`) | in-memory stores in production |
| Events | NATS JetStream (native protocol); signed webhooks for external apps | MQTT for service-to-service |
| Validation | `zod` | ad-hoc `if` checks on request bodies |
| Logging | `pino` | `console.log` in committed code |
| Frontend | React + Vite + React Router (browser routing), Tailwind (shadcn/ui when needed), `oidc-client-ts` for SPA sign-in | Next.js, hash routing, tokens in localStorage |
| Tests | Vitest, Supertest, Playwright, OpenID conformance suite | — |

## 4. Non-negotiable security rules

1. **Never** log passwords, OTPs, tokens, client secrets, authorization codes, cookies or full request bodies of auth endpoints.
2. **Never** store user passwords in plaintext or reversible form. Admins must not be able to read passwords. Hash with Argon2id only.
3. **Never** put secrets in frontend code, the repo, Docker images or test fixtures. Use env vars; keep `.env.example` with placeholders only.
4. **Never** disable or weaken: PKCE, `state`/`nonce` checks, exact redirect-URI matching, signature verification (JWT and SAML), TLS verification, CSRF protection, rate limiting.
5. **Never** add the implicit grant or the password (ROPC) grant.
6. Error messages on login, reset and registration must not reveal whether an account exists.
7. Client secrets: show once, store hashed (SHA-256; see `compareClientSecret` in `server/src/oidc/provider.ts`). Integration secrets (SMTP, LDAP bind, SAML keys): encrypt with AES-256-GCM using the master key.
8. Any change to token claims must be **additive** within a major version.
9. Every admin/state-changing action writes an `AuditEvent`.
10. When unsure about a security decision, **stop and ask** — do not guess.

## 5. Coding conventions

- TypeScript `strict: true`; no `any` without a comment explaining why.
- API routes under `/api/v1/...`; admin routes under `/api/v1/admin/...`; validate input with `zod` at the route boundary.
- Response shape: `{ data, meta }` on success; `{ error: { code, message } }` on failure. Error `code` values are stable strings (e.g. `ACCESS_DENIED`).
- Files: `kebab-case.ts`; classes `PascalCase`; functions/vars `camelCase`; Mongo collections plural `snake_case`.
- One module per domain: `server/src/modules/<domain>/{model,service,controller,routes,schemas}.ts`.
- Business logic in services, not in routes or controllers.
- Login methods are **connector plugins** implementing the `AuthConnector` interface (`server/src/connectors/types.ts`). Never special-case a provider inside core flows.
- Config comes from `server/src/config/*` (validated with `zod` at boot) — never read `process.env` elsewhere.

## 6. Workflow for agents

1. Read the relevant FR/NFR IDs and sequence diagram before coding.
2. Inspect existing files in the area you're changing; make the **smallest safe change**.
3. Add or update tests for every behaviour change (unit + integration; Playwright for login flows).
4. Run locally before claiming success:
   ```bash
   npm run lint && npm run typecheck && npm test && npm run build
   ```
   in each package you touched. **Only report what you actually ran and saw pass.**
5. Update docs when behaviour, config, env vars or APIs change (`README.md`, `docs/`, `.env.example`, OpenAPI spec).
6. Commits: Conventional Commits, referencing IDs — e.g. `feat(auth): add refresh token rotation (FR-AUTH-04)`.
7. Never commit to `main` directly; open a PR from `feat/...`, `fix/...`, `docs/...` branches.
8. New dependency? Justify it in the PR: name, version, why, size, maintenance status, alternatives.

## 7. Things agents must NOT do

- Rewrite large parts of the codebase or reformat unrelated files.
- Upgrade major versions of `oidc-provider`, `mongoose`, `express`, `passport` without an ADR.
- Change token lifetimes, signing algorithms, cookie flags or CORS rules silently.
- Delete migrations, audit logs or test cases to make things pass.
- Commit generated `dist/`, `node_modules/`, `.env`, keys or JWKS files.

## 8. Docker & Compose rules (see `docs/adr/0001-docker-compose-topology.md`)

1. **Only the gateway service `sampguard` may join the external `publicweb` network.** No other service is externally reachable.
2. **Never add `ports:`** to any service — not even "temporarily" in committed files.
3. All services use the project network **`sampguard`** (explicit `name: sampguard`).
4. **Never create, modify or add a fallback for `publicweb`** — it is managed externally (`external: true`).
5. **No TLS/certificates** in this project — the reverse proxy on `publicweb` terminates TLS.
6. **Never add `container_name`** to any service.
7. Every Dockerfile is **multi-stage** with `development` and `production` stages; Compose selects it with `target: ${APP_ENV:-production}`.
8. Production images run as non-root (uid 1000), contain no dev dependencies, no source maps with secrets, no `.env`.
9. New environment variables: add to `.env.example` (placeholder), to the service's `environment:` in `compose.yaml` (only the services that need it), to `server/src/config`, and to the Developer Guide §4.
10. Validate before committing: `docker compose config -q` with both `APP_ENV=development` and `APP_ENV=production`.

## 9. Useful commands

```bash
cp .env.example .env               # then fill values; APP_ENV=development for dev
docker compose up -d --build       # start everything (no ports; open via reverse proxy on publicweb)
docker compose ps                  # health status
docker compose logs -f server
docker compose exec server npm test
docker compose exec server npm run lint
docker compose config -q           # validate compose + .env
```
