# Non-Functional Requirements (NFR) — SampGuard

Version 0.1 · 3 Dec 2026 · Related: [PRD](01-PRD.md) · [FRD](02-FRD.md)

SampGuard is the front door to every product. If it is down, every app is down; if it is breached, every app is breached. NFRs are therefore stricter than for an ordinary app.

---

## 1. Security

| ID | Requirement |
|---|---|
| NFR-SEC-01 | Use **OpenID-Certified** `oidc-provider` for OIDC/OAuth; no hand-written token or crypto code. SAML/LDAP via maintained libraries only. |
| NFR-SEC-02 | Passwords hashed with **Argon2id** (memory ≥ 19 MiB, iterations ≥ 2, parallelism 1, tuned to ~250 ms). Passwords are never stored or logged in plaintext or reversible form. |
| NFR-SEC-03 | Check new passwords against known-breached password lists (k-anonymity API or offline list). Minimum 10 chars; no forced periodic rotation (NIST SP 800-63B). |
| NFR-SEC-04 | Secrets (client secrets, SMTP/API keys, LDAP bind passwords, SAML keys) encrypted at rest with AES-256-GCM using a master key from env/KMS — never in the repo or frontend. Client secrets stored hashed where only verification is needed. |
| NFR-SEC-05 | TLS 1.2+ everywhere (TLS 1.3 preferred); HSTS with preload; LDAP only over LDAPS/StartTLS. |
| NFR-SEC-06 | Token signing keys: RS256/ES256, rotated at least every 90 days, overlap window; private keys never leave the server (KMS/HSM in later phase). |
| NFR-SEC-07 | Short-lived access tokens (default 10 min), refresh tokens with rotation and reuse detection (default 30 days sliding, configurable). |
| NFR-SEC-08 | PKCE required for public clients; exact-match redirect URI validation; `state` and `nonce` enforced. |
| NFR-SEC-09 | Cookies: `Secure`, `HttpOnly`, `SameSite=Lax` (or `None` only where required for front-channel logout); CSRF protection on all forms. |
| NFR-SEC-10 | Security headers: CSP (strict, nonce-based), X-Frame-Options/`frame-ancestors`, Referrer-Policy, Permissions-Policy. |
| NFR-SEC-11 | Rate limiting per IP, per account and per client on login, OTP, registration, token endpoints; bot challenge on anomaly. |
| NFR-SEC-12 | Uniform error messages and timing to prevent user enumeration. |
| NFR-SEC-13 | Admin console requires MFA for all admins; sensitive actions require re-authentication within 5 minutes. |
| NFR-SEC-14 | Least-privilege service accounts for MongoDB/Redis; network isolation (DB not publicly reachable). |
| NFR-SEC-15 | Dependency scanning (npm audit / Dependabot), SAST in CI, container image scanning; no critical/high vulnerabilities at release. |
| NFR-SEC-16 | Independent **penetration test** before GA and annually; OWASP ASVS Level 2 as baseline, Level 3 for auth flows. |
| NFR-SEC-17 | Alignment with ISO/IEC 27001 controls already held by Frequent Research (access control, logging, change management, incident response). |

## 2. Availability & reliability

| ID | Requirement |
|---|---|
| NFR-AV-01 | Availability target **99.9%** monthly for login and token endpoints (≈ 43 min downtime/month); 99.95% target after year 1. |
| NFR-AV-02 | Stateless API nodes (≥ 2) behind a load balancer; MongoDB replica set (3 nodes); Redis with persistence/replica. The base Compose stack runs single-node data services; HA uses managed/multi-node MongoDB and scaled `server` replicas (no `container_name`, so `docker compose up --scale server=2` works). |
| NFR-AV-03 | Zero-downtime deployments (rolling or blue-green); DB migrations backward compatible. |
| NFR-AV-04 | Apps must keep validating already-issued access tokens offline via cached JWKS, so a short IdP outage does not log everyone out. |
| NFR-AV-05 | Backups: MongoDB point-in-time or at least every 6 h snapshots + daily full; encrypted; restore tested monthly. **RPO ≤ 1 h, RTO ≤ 4 h.** |
| NFR-AV-06 | Health (`/healthz`) and readiness (`/readyz`) endpoints; status page. |

## 3. Performance & scalability

| ID | Requirement |
|---|---|
| NFR-PF-01 | Login page first load ≤ 1.5 s on 4G (LCP); JS bundle for login ≤ 150 KB gzipped. |
| NFR-PF-02 | Server latency p95: token endpoint ≤ 150 ms, authorize/login ≤ 300 ms (excluding Argon2 cost and external IdPs). |
| NFR-PF-03 | Support 100k users and 200 logins/second peak in v1 without architectural change; horizontal scale to 1M users. |
| NFR-PF-04 | Admin console lists paginated server-side; any console page ≤ 2 s at 100k users. |

## 4. Privacy & compliance

| ID | Requirement |
|---|---|
| NFR-PR-01 | Compliance with **India DPDP Act 2023** and **EU GDPR** for EU users: lawful basis/consent capture, purpose limitation, data-subject export and erasure. |
| NFR-PR-02 | Data residency configurable at deployment (default region to be confirmed; India preferred). |
| NFR-PR-03 | Minimal data collection; PII fields documented in a data inventory. |
| NFR-PR-04 | Audit logs retained 1 year online, 3 years archived (configurable); logs are append-only and tamper-evident (hash chain). |
| NFR-PR-05 | No passwords, OTPs, tokens or secrets in logs; PII masked in logs. |
| NFR-PR-06 | Cookie/consent banner on public pages where analytics are used. |

## 5. Usability & accessibility

| ID | Requirement |
|---|---|
| NFR-UX-01 | WCAG 2.1 AA for login, registration, Super Workspace and console. |
| NFR-UX-02 | Responsive: desktop, tablet, mobile. |
| NFR-UX-03 | Login completes in ≤ 3 interactions for returning users (email → method → done). |
| NFR-UX-04 | Clear, human error messages; no technical jargon shown to end users. |
| NFR-UX-05 | i18n-ready (English at launch; Hindi and other Sampledge languages later). |
| NFR-UX-06 | Brandable per app (logo, colours) while keeping one consistent flow. |

## 6. Maintainability & extensibility

| ID | Requirement |
|---|---|
| NFR-MT-01 | Stack: Node 24 + Express, React + Vite, MongoDB, Redis; API versioned under `/api/v1`; separate frontend & backend containers; no monorepo tooling. |
| NFR-MT-02 | **Connector plugin interface** for login methods and protocols so new methods are added without modifying core flows. |
| NFR-MT-03 | Adding a new application requires **zero code change** in SampGuard (console configuration only). |
| NFR-MT-04 | Unit test coverage ≥ 80% on auth core; end-to-end tests for every flow in [Sequence Diagrams](05-sequence-diagrams.md); OIDC conformance suite run in CI. |
| NFR-MT-05 | OpenAPI 3.1 for all REST APIs; README covering setup, env vars, deployment, rollback. |
| NFR-MT-06 | Configuration via environment + console; `.env.example` with placeholders only. |
| NFR-MT-07 | Semantic versioning for SDKs; backward-compatible token claims (additive changes only within a major version). |

## 7. Observability

| ID | Requirement |
|---|---|
| NFR-OB-01 | Structured JSON logs with correlation/request IDs across IdP and apps. |
| NFR-OB-02 | Metrics: login success/failure by method & app, latency, token issuance, lockouts, OTP send failures, external IdP errors. |
| NFR-OB-03 | Alerts: error-rate spikes, failed-login spikes (credential stuffing), certificate/key expiry, email bounce rate, DB replication lag. |
| NFR-OB-04 | Security events forwarded to a SIEM-compatible sink (syslog/webhook) — optional. |

## 8. Deployment & operations

| ID | Requirement |
|---|---|
| NFR-OP-01 | Multi-stage Docker images for `server`, `console`, `workspace` with `development` and `production` stages, selected by `APP_ENV` in `.env`. One `compose.yaml` for all environments ([ADR 0001](adr/0001-docker-compose-topology.md)). |
| NFR-OP-06 | Network exposure: only the gateway service `sampguard` joins the externally managed `publicweb` network; no service publishes a port; all services share the project network `sampguard`; no `container_name`; TLS terminated by the external reverse proxy. |
| NFR-OP-07 | Containers run as non-root where the image allows, with `no-new-privileges`, dropped capabilities for app services, read-only gateway filesystem, health checks and log rotation. |
| NFR-OP-02 | Environments: dev, staging (with sandbox apps), production. |
| NFR-OP-03 | CI/CD: lint, test, build, scan, deploy; manual approval for production. |
| NFR-OP-04 | Documented rollback procedure; previous image retained. |
| NFR-OP-05 | Runbooks: key rotation, IdP outage, mass session revocation, compromised client secret, restore from backup. |
