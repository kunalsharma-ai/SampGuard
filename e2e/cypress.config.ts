import { defineConfig } from 'cypress';
import { createHash, randomBytes } from 'node:crypto';
import Redis from 'ioredis';

/**
 * SampGuard end-to-end tests.
 *
 * The tests only talk to SampGuard through its public surface (browser, /oidc,
 * /api/v1). They need a running stack plus two helpers — a mail catcher (Mailpit)
 * and a mock OpenID Connect provider — see compose.e2e.yaml and e2e/README.md.
 * PUBLIC_URL of the stack must be identical to baseUrl.
 */
export default defineConfig({
  e2e: {
    baseUrl: process.env.CYPRESS_BASE_URL ?? 'http://localhost:8080',
    specPattern: 'cypress/e2e/**/*.cy.ts',
    supportFile: 'cypress/support/e2e.ts',
    video: false,
    screenshotOnRunFailure: true,
    viewportWidth: 1200,
    viewportHeight: 800,
    defaultCommandTimeout: 10_000,
    requestTimeout: 20_000,
    responseTimeout: 30_000,
    pageLoadTimeout: 30_000,
    retries: { runMode: 1, openMode: 0 },
    // Every test starts with clean cookies / storage; tests build their own data.
    testIsolation: true,
    env: {
      ADMIN_EMAIL: process.env.E2E_ADMIN_EMAIL,
      ADMIN_PASSWORD: process.env.E2E_ADMIN_PASSWORD,
      MAILPIT_URL: process.env.E2E_MAILPIT_URL ?? 'http://mailpit:8025',
      IDP_CONTROL_URL: process.env.E2E_IDP_CONTROL_URL ?? 'http://mock-idp:9080',
      IDP_ISSUER: process.env.E2E_IDP_ISSUER ?? 'https://mock-idp:9443',
      IDP_CLIENT_ID: process.env.E2E_IDP_CLIENT_ID ?? 'e2e-idp-client',
      IDP_CLIENT_SECRET: process.env.E2E_IDP_CLIENT_SECRET ?? 'e2e-idp-secret',
    },
    setupNodeEvents(on) {
      on('task', {
        /** PKCE pair, computed in Node so the specs do not depend on Web Crypto. */
        pkce() {
          const verifier = randomBytes(48).toString('base64url');
          return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
        },
        /** Is a helper service (mail catcher, mock IdP) reachable? Lets specs skip instead of failing. */
        async ping(url: string) {
          try {
            const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
            return res.status < 500;
          } catch {
            return false;
          }
        },
        /**
         * Clears SampGuard's rate-limit counters (Redis keys `rl:*`) so one spec
         * cannot lock out the next one. Needs E2E_REDIS_URL; without it this is a no-op
         * and `false` is returned (a few rate-limit specs then skip).
         */
        async resetRateLimits() {
          const url = process.env.E2E_REDIS_URL;
          if (!url) return false;
          const redis = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 4000 });
          try {
            await redis.connect();
            const keys = await redis.keys('rl:*');
            if (keys.length) await redis.del(...keys);
            return true;
          } finally {
            redis.disconnect();
          }
        },
        redisConfigured() {
          return Boolean(process.env.E2E_REDIS_URL);
        },
      });
    },
  },
});
