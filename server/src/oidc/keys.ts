import { exportJWK, generateKeyPair, type JWK } from 'jose';
import { randomUUID } from 'node:crypto';
import type { Db } from 'mongodb';
import { decrypt, encrypt } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';

/**
 * Token signing keys, generated on first boot and stored ENCRYPTED in MongoDB
 * (collection signing_keys). Rotation: add a new key (it becomes the active
 * signer); old keys stay published in JWKS until retired (NFR-SEC-06).
 */
interface KeyDoc {
  _id: string;
  alg: 'RS256';
  status: 'active' | 'retiring' | 'retired';
  encryptedJwk: string;
  createdAt: Date;
}

export async function createSigningKey(db: Db, key: Buffer): Promise<string> {
  const { privateKey } = await generateKeyPair('RS256', { modulusLength: 2048, extractable: true });
  const jwk = await exportJWK(privateKey);
  const kid = randomUUID();
  const doc: KeyDoc = {
    _id: kid,
    alg: 'RS256',
    status: 'active',
    encryptedJwk: encrypt(JSON.stringify({ ...jwk, kid, alg: 'RS256', use: 'sig' }), key),
    createdAt: new Date(),
  };
  await db.collection<KeyDoc>('signing_keys').updateMany({ status: 'active' }, { $set: { status: 'retiring' } });
  await db.collection<KeyDoc>('signing_keys').insertOne(doc);
  logger.info({ kid }, 'created new token signing key');
  return kid;
}

/** Returns private JWKs: active key first (used for signing), then retiring keys. */
export async function loadSigningKeys(db: Db, key: Buffer): Promise<JWK[]> {
  const col = db.collection<KeyDoc>('signing_keys');
  let docs = await col.find({ status: { $in: ['active', 'retiring'] } }).sort({ createdAt: -1 }).toArray();
  if (!docs.some((d) => d.status === 'active')) {
    await createSigningKey(db, key);
    docs = await col.find({ status: { $in: ['active', 'retiring'] } }).sort({ createdAt: -1 }).toArray();
  }
  docs.sort((a, b) => (a.status === 'active' ? -1 : b.status === 'active' ? 1 : 0));
  return docs.map((d) => JSON.parse(decrypt(d.encryptedJwk, key)) as JWK);
}
