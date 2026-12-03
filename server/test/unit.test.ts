import { describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { decrypt, deriveKey, encrypt, randomToken, safeEqual, sha256 } from '../src/lib/crypto.js';
import { hashPassword, passwordPolicyErrors, verifyPassword } from '../src/lib/password.js';
import { decideAccess } from '../src/modules/entitlements/service.js';
import { loadConfig } from '../src/config/index.js';
import { toClientMetadata } from '../src/oidc/clients.js';
import { CONSOLE_CLIENT_ID, WORKSPACE_CLIENT_ID } from '../src/oidc/built-in-clients.js';
import type { ApplicationFields } from '../src/models/application.js';

describe('crypto (NFR-SEC-04)', () => {
  const key = deriveKey('unit-test-master-key-1234567890');

  it('round-trips AES-256-GCM', () => {
    const enc = encrypt('top secret', key);
    expect(enc.startsWith('v1.')).toBe(true);
    expect(enc).not.toContain('top secret');
    expect(decrypt(enc, key)).toBe('top secret');
  });

  it('rejects tampered ciphertext', () => {
    const parts = encrypt('payload', key).split('.');
    parts[3] = Buffer.from('tampered!').toString('base64url');
    expect(() => decrypt(parts.join('.'), key)).toThrow();
  });

  it('rejects the wrong key', () => {
    const enc = encrypt('payload', key);
    expect(() => decrypt(enc, deriveKey('another-master-key-0987654321'))).toThrow();
  });

  it('creates unique random tokens and stable hashes', () => {
    expect(randomToken()).not.toBe(randomToken());
    expect(randomToken().length).toBeGreaterThanOrEqual(43);
    expect(sha256('a')).toBe(sha256('a'));
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('passwords (FR-LM-01, NFR-SEC-02/03)', () => {
  it('hashes with argon2id and verifies', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'correct horse battery staple')).toBe(true);
    expect(await verifyPassword(hash, 'wrong password!!')).toBe(false);
    expect(await verifyPassword('not-a-hash', 'x')).toBe(false);
  });

  it('enforces the policy', () => {
    expect(passwordPolicyErrors('short')).toHaveLength(1);
    expect(passwordPolicyErrors('aaaaaaaaaaaa')).toContain('Password must not be a single repeated character.');
    expect(passwordPolicyErrors('password123')).toContain('This password is too common.');
    expect(passwordPolicyErrors('kunal-sharma-2026', { email: 'kunal@example.com' })).toContain('Password must not contain your email name.');
    expect(passwordPolicyErrors('a long enough passphrase')).toEqual([]);
  });
});

describe('entitlements decideAccess (FR-ENT-04)', () => {
  const ws1 = new Types.ObjectId();
  const ws2 = new Types.ObjectId();
  const userId = new Types.ObjectId();
  const other = new Types.ObjectId();
  const user = { _id: userId, status: 'active', consoleRole: null, memberships: [{ workspaceId: ws1, role: 'owner' }] };

  it('denies inactive users for every client', () => {
    expect(decideAccess({ ...user, status: 'disabled' }, WORKSPACE_CLIENT_ID, []).reason).toBe('USER_INACTIVE');
    expect(decideAccess({ ...user, status: 'pending_activation' }, 'sampforce', []).allowed).toBe(false);
  });

  it('console requires a console role', () => {
    expect(decideAccess(user, CONSOLE_CLIENT_ID, []).reason).toBe('NOT_ADMIN');
    expect(decideAccess({ ...user, consoleRole: 'support_admin' }, CONSOLE_CLIENT_ID, [])).toMatchObject({ allowed: true, roles: ['support_admin'] });
  });

  it('workspace portal is open to any active user', () => {
    expect(decideAccess(user, WORKSPACE_CLIENT_ID, [])).toMatchObject({ allowed: true, workspaceId: String(ws1), workspaceRole: 'owner' });
  });

  it('grants via a workspace-wide entitlement and merges roles', () => {
    const d = decideAccess(user, 'sampforce', [
      { workspaceId: ws1, clientId: 'sampforce', userId: null, roles: ['User'], status: 'active' },
      { workspaceId: ws1, clientId: 'sampforce', userId, roles: ['Admin'], status: 'active' },
    ]);
    expect(d).toMatchObject({ allowed: true, workspaceId: String(ws1), workspaceRole: 'owner' });
    expect(d.roles.sort()).toEqual(['Admin', 'User']);
  });

  it('denies other workspaces, other users, other apps, revoked and expired entitlements', () => {
    const now = new Date('2026-12-03T00:00:00Z');
    const cases = [
      { workspaceId: ws2, clientId: 'sampforce', userId: null, roles: ['User'], status: 'active' },
      { workspaceId: ws1, clientId: 'sampforce', userId: other, roles: ['User'], status: 'active' },
      { workspaceId: ws1, clientId: 'sampbidx', userId: null, roles: ['User'], status: 'active' },
      { workspaceId: ws1, clientId: 'sampforce', userId: null, roles: ['User'], status: 'revoked' },
      { workspaceId: ws1, clientId: 'sampforce', userId: null, roles: ['User'], status: 'active', validUntil: new Date('2026-12-01') },
    ];
    for (const e of cases) expect(decideAccess(user, 'sampforce', [e], now).reason).toBe('NO_ENTITLEMENT');
  });
});

describe('config validation', () => {
  const base = {
    PUBLIC_URL: 'https://accounts.example.com/',
    MONGODB_URI: 'mongodb://x',
    REDIS_URL: 'redis://x',
    MASTER_KEY: 'a'.repeat(32),
    COOKIE_SECRETS: 'b'.repeat(32) + ',' + 'c'.repeat(32),
  };

  it('derives issuer and strips trailing slash', () => {
    const c = loadConfig(base);
    expect(c.PUBLIC_URL).toBe('https://accounts.example.com');
    expect(c.ISSUER_URL).toBe('https://accounts.example.com/oidc');
    expect(c.COOKIE_SECRETS).toHaveLength(2);
    expect(c.NODE_ENV).toBe('production');
  });

  it('fails fast on missing or weak values', () => {
    expect(() => loadConfig({ ...base, MASTER_KEY: 'short' })).toThrow(/MASTER_KEY/);
    expect(() => loadConfig({ ...base, PUBLIC_URL: 'not a url' })).toThrow(/PUBLIC_URL/);
    expect(() => loadConfig({ ...base, COOKIE_SECRETS: 'x'.repeat(20) + ',tiny' })).toThrow(/COOKIE_SECRETS/);
  });
});

describe('application → OIDC client metadata (FR-APP-*)', () => {
  const app = {
    _id: new Types.ObjectId(),
    name: 'SampForce',
    clientId: 'sampforce',
    type: 'web',
    status: 'active',
    redirectUris: ['https://sampforce.example.com/auth/callback'],
    postLogoutRedirectUris: [],
    roles: ['User'],
    allowClientCredentials: false,
    secretHash: sha256('secret'),
  } as unknown as ApplicationFields & { secretHash: string };

  it('confidential web app uses the hashed secret and code flow only', () => {
    const m = toClientMetadata(app)!;
    expect(m.client_secret).toBe(sha256('secret'));
    expect(m.token_endpoint_auth_method).toBe('client_secret_basic');
    expect(m.response_types).toEqual(['code']);
    expect(m.grant_types).toEqual(['authorization_code', 'refresh_token']);
  });

  it('SPA is a public client without secret', () => {
    const m = toClientMetadata({ ...app, type: 'spa' } as typeof app)!;
    expect(m.token_endpoint_auth_method).toBe('none');
    expect(m.client_secret).toBeUndefined();
  });

  it('retired apps and confidential apps without secret are not usable', () => {
    expect(toClientMetadata({ ...app, status: 'retired' } as typeof app)).toBeUndefined();
    expect(toClientMetadata({ ...app, secretHash: undefined } as unknown as typeof app)).toBeUndefined();
  });

  it('client credentials only when enabled', () => {
    expect(toClientMetadata({ ...app, allowClientCredentials: true } as typeof app)!.grant_types).toContain('client_credentials');
  });
});
