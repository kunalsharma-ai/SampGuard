import type { Adapter, AdapterPayload, ClientMetadata } from 'oidc-provider';
import type { Collection, Db } from 'mongodb';

/**
 * MongoDB storage adapter for oidc-provider.
 * One collection per model (oidc_session, oidc_access_token, …) with a TTL
 * index on expiresAt. Clients are NOT stored here; they come from the
 * `resolveClient` function (built-in clients + the applications collection).
 */
type Doc = {
  _id: string;
  payload: AdapterPayload;
  expiresAt?: Date;
  accountId?: string;
  grantId?: string;
  userCode?: string;
  uid?: string;
};

const snake = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();

let database: Db | undefined;
let clientResolver: ((id: string) => Promise<ClientMetadata | undefined>) | undefined;

export function configureAdapter(db: Db, resolveClient: (id: string) => Promise<ClientMetadata | undefined>): void {
  database = db;
  clientResolver = resolveClient;
}

export const OIDC_MODELS = [
  'Session',
  'AccessToken',
  'AuthorizationCode',
  'RefreshToken',
  'DeviceCode',
  'ClientCredentials',
  'Interaction',
  'ReplayDetection',
  'PushedAuthorizationRequest',
  'Grant',
  'BackchannelAuthenticationRequest',
] as const;

export const collectionName = (model: string) => `oidc_${snake(model)}`;

export async function ensureOidcIndexes(db: Db): Promise<void> {
  await Promise.all(
    OIDC_MODELS.map(async (model) => {
      const col = db.collection(collectionName(model));
      await col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await col.createIndex({ grantId: 1 }, { sparse: true });
      await col.createIndex({ accountId: 1 }, { sparse: true });
      if (model === 'Session') await col.createIndex({ uid: 1 }, { unique: true, sparse: true });
      if (model === 'DeviceCode') await col.createIndex({ userCode: 1 }, { unique: true, sparse: true });
    }),
  );
}

/** Removes every session, grant and token of an account (disable user, logout everywhere). */
export async function revokeAllForAccount(db: Db, accountId: string): Promise<number> {
  const results = await Promise.all(
    ['Session', 'AccessToken', 'AuthorizationCode', 'RefreshToken', 'Grant', 'Interaction'].map((m) =>
      db.collection(collectionName(m)).deleteMany({ accountId }),
    ),
  );
  return results.reduce((n, r) => n + r.deletedCount, 0);
}

export class MongoAdapter implements Adapter {
  private readonly name: string;

  constructor(name: string) {
    this.name = name;
  }

  private get col(): Collection<Doc> {
    if (!database) throw new Error('OIDC adapter not configured');
    return database.collection<Doc>(collectionName(this.name));
  }

  async upsert(id: string, payload: AdapterPayload, expiresIn: number): Promise<void> {
    const doc: Partial<Doc> = { payload };
    if (expiresIn) doc.expiresAt = new Date(Date.now() + expiresIn * 1000);
    if (payload.accountId) doc.accountId = payload.accountId;
    if (payload.grantId) doc.grantId = payload.grantId;
    if (payload.userCode) doc.userCode = payload.userCode;
    if (payload.uid) doc.uid = payload.uid;
    await this.col.updateOne({ _id: id }, { $set: doc }, { upsert: true });
  }

  async find(id: string): Promise<AdapterPayload | undefined> {
    if (this.name === 'Client') {
      return clientResolver ? ((await clientResolver(id)) as AdapterPayload | undefined) : undefined;
    }
    const doc = await this.col.findOne({ _id: id });
    if (!doc) return undefined;
    if (doc.expiresAt && doc.expiresAt.getTime() <= Date.now()) return undefined;
    return doc.payload;
  }

  async findByUserCode(userCode: string): Promise<AdapterPayload | undefined> {
    return (await this.col.findOne({ userCode }))?.payload;
  }

  async findByUid(uid: string): Promise<AdapterPayload | undefined> {
    return (await this.col.findOne({ uid }))?.payload;
  }

  async consume(id: string): Promise<void> {
    await this.col.updateOne({ _id: id }, { $set: { 'payload.consumed': Math.floor(Date.now() / 1000) } });
  }

  async destroy(id: string): Promise<void> {
    await this.col.deleteOne({ _id: id });
  }

  async revokeByGrantId(grantId: string): Promise<void> {
    await this.col.deleteMany({ grantId });
  }
}
