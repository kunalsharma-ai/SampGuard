import { config } from './config/index.js';
import { logger } from './lib/logger.js';
import { deriveKey } from './lib/crypto.js';
import { setMasterKey } from './lib/secrets.js';
import { connectMongo, mongoDb } from './db/mongo.js';
import { connectRedis } from './db/redis.js';
import { closeBus, connectBus } from './events/bus.js';
import { MongoAdapter, configureAdapter, ensureOidcIndexes } from './oidc/adapter.js';
import { makeClientResolver } from './oidc/clients.js';
import { loadSigningKeys } from './oidc/keys.js';
import { accessTokenClaims, findAccount } from './oidc/account.js';
import { createProvider } from './oidc/provider.js';
import { configureTokenVerification } from './middleware/require-token.js';
import { registerConnectors } from './connectors/registry.js';
import { bootstrap } from './bootstrap.js';
import { createApp } from './app.js';

async function main(): Promise<void> {
  const cfg = config();
  logger.level = cfg.LOG_LEVEL;
  const masterKey = deriveKey(cfg.MASTER_KEY);
  setMasterKey(masterKey);

  await connectMongo(cfg.MONGODB_URI);
  connectRedis(cfg.REDIS_URL);
  await connectBus(cfg.NATS_URL, cfg.NATS_TOKEN).catch((err: Error) => logger.error({ err: err.message }, 'NATS connection failed — continuing without events'));

  const db = mongoDb();
  await ensureOidcIndexes(db);
  configureAdapter(db, makeClientResolver(cfg.PUBLIC_URL));
  const jwks = await loadSigningKeys(db, masterKey);
  configureTokenVerification(jwks, cfg.ISSUER_URL);
  registerConnectors();
  await bootstrap(cfg);

  const provider = createProvider({
    issuer: cfg.ISSUER_URL,
    jwks,
    cookieKeys: cfg.COOKIE_SECRETS,
    adapter: MongoAdapter,
    findAccount,
    accessTokenClaims,
    production: cfg.NODE_ENV === 'production',
    trustProxyHops: cfg.TRUST_PROXY,
  });
  provider.on('server_error', (_ctx, err) => logger.error({ err }, 'oidc server_error'));
  provider.on('grant.error', (_ctx, err) => logger.warn({ err: err.message }, 'oidc grant.error'));

  const app = createApp(cfg, provider);
  const server = app.listen(cfg.PORT, () => logger.info({ port: cfg.PORT, issuer: cfg.ISSUER_URL }, 'SampGuard server listening'));

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    server.close(async () => {
      await closeBus().catch(() => undefined);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
