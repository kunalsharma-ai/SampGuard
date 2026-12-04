import { describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import { exportJWK, generateKeyPair, type JWK } from 'jose';
import type { Adapter } from 'oidc-provider';
import { IpBlockIndex, isTooBroad, normaliseIp, parseEntry } from '../src/modules/ip-blocks/matcher.js';
import { createProvider } from '../src/oidc/provider.js';

describe('IP entry parsing (FR-SEC-07)', () => {
  it('accepts single IPs and CIDR ranges, IPv4 and IPv6', () => {
    expect(parseEntry('203.0.113.7')).toEqual({ value: '203.0.113.7', type: 'ipv4', prefix: null });
    expect(parseEntry(' 203.0.113.0/24 ')).toEqual({ value: '203.0.113.0/24', type: 'ipv4', prefix: 24 });
    expect(parseEntry('2001:db8::1')?.type).toBe('ipv6');
    expect(parseEntry('2001:db8::/48')).toMatchObject({ type: 'ipv6', prefix: 48 });
    expect(parseEntry('::ffff:198.51.100.4')?.value).toBe('198.51.100.4');
  });

  it('rejects garbage', () => {
    for (const bad of ['', 'abc', '300.1.1.1', '1.2.3', '1.2.3.4/33', '1.2.3.4/-1', '1.2.3.4/24/1', '2001:db8::/129', '1.2.3.4/x', 'localhost']) {
      expect(parseEntry(bad), bad).toBeNull();
    }
  });

  it('flags ranges that are too broad', () => {
    expect(isTooBroad(parseEntry('10.0.0.0/7')!)).toBe(true);
    expect(isTooBroad(parseEntry('10.0.0.0/8')!)).toBe(false);
    expect(isTooBroad(parseEntry('2001::/16')!)).toBe(true);
    expect(isTooBroad(parseEntry('1.2.3.4')!)).toBe(false);
  });

  it('normalises IPv4-mapped IPv6 from Express', () => {
    expect(normaliseIp('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(normaliseIp('nonsense')).toBeNull();
    expect(normaliseIp(undefined)).toBeNull();
  });
});

describe('IpBlockIndex: global, single-user and multi-user rules (FR-SEC-07/08)', () => {
  const now = new Date('2026-12-04T10:00:00Z');
  const index = new IpBlockIndex([
    { id: 'global', entries: ['198.51.100.0/24'], scope: 'all', userIds: [] },
    { id: 'single', entries: ['203.0.113.7'], scope: 'users', userIds: ['u1'] },
    { id: 'multi', entries: ['192.0.2.0/28', '2001:db8:abcd::/48'], scope: 'users', userIds: ['u2', 'u3'] },
    { id: 'expired', entries: ['100.64.0.1'], scope: 'all', userIds: [], expiresAt: new Date('2026-12-01') },
    { id: 'future', entries: ['100.64.0.2'], scope: 'all', userIds: [], expiresAt: new Date('2027-01-01') },
  ]);

  it('global rule blocks everyone, including unknown users', () => {
    expect(index.matchGlobal('198.51.100.200', now)?.id).toBe('global');
    expect(index.matchGlobal('::ffff:198.51.100.5', now)?.id).toBe('global');
    expect(index.matchUser('198.51.100.1', 'anyone', now)?.id).toBe('global');
    expect(index.matchGlobal('198.51.101.1', now)).toBeUndefined();
  });

  it('single-user rule only blocks that user', () => {
    expect(index.matchUser('203.0.113.7', 'u1', now)?.id).toBe('single');
    expect(index.matchUser('203.0.113.7', 'u2', now)).toBeUndefined();
    expect(index.matchGlobal('203.0.113.7', now)).toBeUndefined();
    expect(index.matchUser('203.0.113.8', 'u1', now)).toBeUndefined();
  });

  it('multi-user rule blocks every listed user, IPv4 range and IPv6 range', () => {
    expect(index.matchUser('192.0.2.15', 'u2', now)?.id).toBe('multi');
    expect(index.matchUser('192.0.2.15', 'u3', now)?.id).toBe('multi');
    expect(index.matchUser('192.0.2.16', 'u2', now)).toBeUndefined();
    expect(index.matchUser('2001:db8:abcd:12::1', 'u3', now)?.id).toBe('multi');
    expect(index.matchUser('192.0.2.15', 'u1', now)).toBeUndefined();
  });

  it('expired rules stop applying; future expiry still applies', () => {
    expect(index.matchGlobal('100.64.0.1', now)).toBeUndefined();
    expect(index.matchGlobal('100.64.0.2', now)?.id).toBe('future');
  });

  it('ignores invalid client IPs', () => {
    expect(index.matchGlobal('not-an-ip', now)).toBeUndefined();
    expect(index.matchUser(undefined, 'u1', now)).toBeUndefined();
  });
});

describe('client IP behind proxies cannot be spoofed', () => {
  async function providerWithHops(hops: number) {
    const { privateKey } = await generateKeyPair('RS256', { extractable: true });
    const jwk = { ...(await exportJWK(privateKey)), kid: 'k', alg: 'RS256', use: 'sig' } as JWK;
    class NoopAdapter implements Adapter {
      async upsert() {}
      async find() {
        return undefined;
      }
      async findByUid() {
        return undefined;
      }
      async findByUserCode() {
        return undefined;
      }
      async consume() {}
      async destroy() {}
      async revokeByGrantId() {}
    }
    const provider = createProvider({
      issuer: 'http://localhost/oidc',
      jwks: [jwk],
      cookieKeys: ['k'.repeat(32)],
      adapter: NoopAdapter,
      findAccount: async () => undefined,
      production: false,
      trustProxyHops: hops,
    });
    let seen = '';
    provider.use(async (ctx, next) => {
      seen = ctx.ip;
      await next();
    });
    const app = express();
    app.set('trust proxy', hops);
    let expressSeen = '';
    app.use((req, _res, next) => {
      expressSeen = req.ip ?? '';
      next();
    });
    app.use('/oidc', provider.callback());
    return { app, ip: () => seen, expressIp: () => expressSeen };
  }

  it('oidc-provider sees the same client IP as Express (2 trusted hops)', async () => {
    const t = await providerWithHops(2);
    // spoofed-by-client, client as added by outer proxy, outer proxy as added by gateway
    await request(t.app).get('/oidc/.well-known/openid-configuration').set('X-Forwarded-For', '6.6.6.6, 203.0.113.50, 10.0.0.2');
    expect(t.expressIp()).toBe('203.0.113.50');
    expect(t.ip()).toBe('203.0.113.50');
  });

  it('without trusted proxies the header is ignored', async () => {
    const t = await providerWithHops(0);
    await request(t.app).get('/oidc/.well-known/openid-configuration').set('X-Forwarded-For', '6.6.6.6');
    expect(t.ip()).not.toBe('6.6.6.6');
    expect(t.expressIp()).not.toBe('6.6.6.6');
  });
});
