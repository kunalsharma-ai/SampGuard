# ADR 0001 — Docker Compose topology and image build stages

| Field | Value |
|---|---|
| Status | Accepted |
| Date | 3 Dec 2026 |
| Deciders | Kunal Sharma (product owner), SampGuard tech lead |

## Context

SampGuard runs as several containers (identity server, Admin Console, Super Workspace, MongoDB, Redis, NATS). The hosting environment already has a reverse proxy on a shared Docker network called `publicweb` that terminates TLS for all projects. We need a deployment layout that exposes as little as possible and works the same in development and production.

## Decision

### Compose rules
1. **Only the gateway is externally reachable.** No other service joins `publicweb`.
2. **No service publishes a port** (`ports:` is not used anywhere).
3. **One project network named after the project:** `sampguard` (explicit `name:` so Compose does not prefix it).
4. **Gateway service** uses nginx (`nginxinc/nginx-unprivileged`) and joins both `sampguard` and the external `publicweb` network.
5. **`publicweb` is external** (`external: true`). Compose does not create it and has no fallback for it.
6. **No TLS in this stack.** The reverse proxy on `publicweb` owns certificates; the gateway listens on plain HTTP `:8080`.
7. **The gateway service is named after the project:** `sampguard`. The reverse proxy forwards to `http://sampguard:8080`.
8. **No `container_name`** on any service (allows scaling and avoids name clashes).

### Image rules
1. **Every Dockerfile is multi-stage** with at least `development` and `production` stages.
2. **The stage is selected from `.env`:** `build.target: ${APP_ENV:-production}`.
3. Live reload in development is an **optional overlay** (`compose.dev.yaml`, source bind-mounts only), switched on from `.env` with `COMPOSE_FILE=compose.yaml:compose.dev.yaml`. It adds no ports and no networks.

### Topology

```mermaid
flowchart LR
  Internet((Internet)) -->|HTTPS| RP[Reverse proxy<br/>managed externally]
  subgraph publicweb [network: publicweb - external]
    RP
  end
  RP -->|HTTP :8080| GW
  subgraph sg [network: sampguard]
    GW[sampguard<br/>nginx gateway]
    S[server :4000]
    C[console :8080]
    W[workspace :8080]
    M[(mongo :27017)]
    R[(redis :6379)]
    N[(nats :4222)]
  end
  GW -->|/api /oidc /saml /scim| S
  GW -->|/admin/| C
  GW -->|/| W
  S --> M & R & N
```

Gateway routes:

| Path | Upstream |
|---|---|
| `/api/`, `/oidc/`, `/saml/`, `/scim/` | `server:4000` |
| `/admin/` | `console:8080` |
| `/` | `workspace:8080` |
| `/gateway-health` | gateway itself |

The OIDC issuer is therefore `${PUBLIC_URL}/oidc` (discovery at `${PUBLIC_URL}/oidc/.well-known/openid-configuration`).

## Consequences

- **Smaller attack surface:** MongoDB, Redis, NATS and the Node server are unreachable from outside the `sampguard` network.
- **Same origin for everything** (`/`, `/admin/`, `/api/`, `/oidc/`): no CORS between SampGuard's own frontends and API, cookies stay first-party.
- **The `sampguard` network is not created with Docker's `internal: true`** flag, because the server must make outbound connections (SMTP, Google/Microsoft OIDC, client SAML metadata, client LDAP servers). "Internal" here means *no published ports and no membership of `publicweb`*. If stricter isolation is needed later, add a second `internal: true` network for the data services only (requires a follow-up ADR, since this ADR mandates a single project network).
- **Local development also needs a `publicweb` network and a reverse proxy on it** to open the app in a browser, because no ports are published (see Developer Guide §2).
- **Data stores in Compose are single-node.** MongoDB runs as a one-member replica set (needed for transactions). For production high availability, use a managed or multi-node MongoDB and point `MONGODB_URI` at it (follow-up ADR).
- Frontends receive no build-time secrets; they call same-origin APIs and read runtime settings from `/api/v1/public-config`.

## Alternatives considered

| Option | Why not |
|---|---|
| Publish ports per service (`4000:4000`, …) | Violates rules 1–2; exposes internals |
| TLS in the gateway (certbot) | Duplicates the external reverse proxy; rule 6 |
| Separate subdomains per frontend | More DNS/TLS work, cross-origin cookies and CORS; path routing is simpler |
| Different Dockerfiles for dev and prod | Drift between environments; multi-stage keeps one source of truth |
