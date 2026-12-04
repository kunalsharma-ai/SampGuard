import type { NextFunction, Request, Response } from 'express';
import { IpBlock } from '../../models/ip-block.js';
import { logger } from '../../lib/logger.js';
import { AppError } from '../../lib/http.js';
import { IpBlockIndex, type RuleLike } from './matcher.js';

/**
 * Active IP block rules are cached in memory and reloaded every 15 seconds
 * (and immediately after a change on this instance), so checks cost no
 * database round-trip. With several server replicas a change applies
 * everywhere within 15 seconds.
 */
const TTL_MS = 15_000;
let index = new IpBlockIndex([]);
let loadedAt = 0;
let loading: Promise<void> | undefined;

async function reload(): Promise<void> {
  const now = new Date();
  const docs = await IpBlock.find({ status: 'active', $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] })
    .select('entries scope userIds expiresAt')
    .lean();
  index = new IpBlockIndex(
    docs.map<RuleLike>((d) => ({
      id: String(d._id),
      entries: d.entries,
      scope: d.scope,
      userIds: (d.userIds ?? []).map(String),
      expiresAt: d.expiresAt ?? null,
    })),
  );
  loadedAt = Date.now();
}

export async function ipIndex(): Promise<IpBlockIndex> {
  if (Date.now() - loadedAt > TTL_MS) {
    loading ??= reload()
      .catch((err: Error) => logger.error({ err: err.message }, 'failed to load IP block rules — keeping previous rules'))
      .finally(() => {
        loading = undefined;
      });
    await loading;
  }
  return index;
}

export function invalidateIpBlocks(): void {
  loadedAt = 0;
}

/** Counts hits for the console (fire and forget). */
export function recordHit(ruleId: string): void {
  IpBlock.updateOne({ _id: ruleId }, { $inc: { hits: 1 }, $set: { lastHitAt: new Date() } }).catch(() => undefined);
}

export const IP_BLOCKED_MESSAGE = 'Sign-in from your network is not allowed. If you think this is a mistake, contact your administrator.';

/**
 * Express middleware for browser-facing routes: rejects IPs on a global
 * ("all users") block. Server-to-server OIDC endpoints are not covered here
 * (see app.ts), because their caller is an app's server, not the user.
 */
export async function blockGlobalIps(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rule = (await ipIndex()).matchGlobal(req.ip);
    if (!rule) return next();
    recordHit(rule.id);
    const wantsHtml = (req.get('accept') ?? '').includes('text/html');
    if (wantsHtml) {
      res.status(403).type('html').send(blockedPage());
      return;
    }
    next(new AppError(403, 'IP_BLOCKED', IP_BLOCKED_MESSAGE));
  } catch (err) {
    next(err);
  }
}

function blockedPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Access blocked · SampGuard</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f8fafc;font-family:system-ui,Segoe UI,Arial,sans-serif;color:#0f172a}main{background:#fff;max-width:420px;margin:16px;padding:32px;border-radius:16px;box-shadow:0 10px 40px rgba(15,23,42,.08)}b{color:#4f46e5}p{color:#475569;line-height:1.5}</style></head>
<body><main><div style="font-weight:800;font-size:20px">Samp<b>Guard</b></div><h1 style="font-size:20px">Access from your network is blocked</h1><p>${IP_BLOCKED_MESSAGE}</p></main></body></html>`;
}
