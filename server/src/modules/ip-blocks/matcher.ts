import { BlockList, isIP } from 'node:net';

/**
 * Pure IP matching (unit-tested). Uses Node's built-in net.BlockList for exact
 * IPv4/IPv6 and CIDR matching — no string tricks.
 */

export interface RuleLike {
  id: string;
  entries: string[];
  scope: 'all' | 'users';
  userIds: string[];
  expiresAt?: Date | null;
}

/** Strips the IPv4-mapped IPv6 prefix Express may report (::ffff:1.2.3.4). */
export function normaliseIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  const v = ip.trim().replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, '$1');
  return isIP(v) ? v : null;
}

/**
 * Validates and normalises one entry: "203.0.113.7", "203.0.113.0/24",
 * "2001:db8::/32". Returns null when invalid.
 */
export function parseEntry(raw: string): { value: string; type: 'ipv4' | 'ipv6'; prefix: number | null } | null {
  const s = raw.trim();
  if (!s) return null;
  const [addr, prefixStr, extra] = s.split('/');
  if (extra !== undefined || !addr) return null;
  const ip = normaliseIp(addr);
  if (!ip) return null;
  const type = isIP(ip) === 4 ? 'ipv4' : 'ipv6';
  if (prefixStr === undefined) return { value: ip, type, prefix: null };
  if (!/^\d{1,3}$/.test(prefixStr)) return null;
  const prefix = Number(prefixStr);
  const max = type === 'ipv4' ? 32 : 128;
  if (prefix < 0 || prefix > max) return null;
  return { value: `${ip}/${prefix}`, type, prefix };
}

/** Very wide ranges block huge parts of the internet; reject them as likely mistakes. */
export function isTooBroad(entry: { type: 'ipv4' | 'ipv6'; prefix: number | null }): boolean {
  if (entry.prefix === null) return false;
  return entry.type === 'ipv4' ? entry.prefix < 8 : entry.prefix < 32;
}

function buildList(entries: string[]): BlockList {
  const list = new BlockList();
  for (const raw of entries) {
    const e = parseEntry(raw);
    if (!e) continue;
    const [addr] = e.value.split('/');
    if (e.prefix === null) list.addAddress(addr!, e.type);
    else list.addSubnet(addr!, e.prefix, e.type);
  }
  return list;
}

function matches(list: BlockList, ip: string): boolean {
  return list.check(ip, isIP(ip) === 4 ? 'ipv4' : 'ipv6');
}

export class IpBlockIndex {
  private readonly compiled: { rule: RuleLike; list: BlockList }[];

  constructor(rules: RuleLike[]) {
    this.compiled = rules.map((rule) => ({ rule, list: buildList(rule.entries) }));
  }

  /** First active rule that blocks this IP for everyone. */
  matchGlobal(rawIp: string | undefined | null, now = new Date()): RuleLike | undefined {
    const ip = normaliseIp(rawIp);
    if (!ip) return undefined;
    return this.compiled.find((c) => c.rule.scope === 'all' && !expired(c.rule, now) && matches(c.list, ip))?.rule;
  }

  /** First active rule that blocks this IP for this user (global rules included). */
  matchUser(rawIp: string | undefined | null, userId: string, now = new Date()): RuleLike | undefined {
    const ip = normaliseIp(rawIp);
    if (!ip) return undefined;
    return this.compiled.find(
      (c) =>
        !expired(c.rule, now) &&
        (c.rule.scope === 'all' || c.rule.userIds.includes(userId)) &&
        matches(c.list, ip),
    )?.rule;
  }

  get size(): number {
    return this.compiled.length;
  }
}

const expired = (r: RuleLike, now: Date) => Boolean(r.expiresAt && r.expiresAt <= now);
