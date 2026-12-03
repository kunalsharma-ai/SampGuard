import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from 'rate-limiter-flexible';
import { redis } from '../db/redis.js';
import { AppError } from './http.js';

/**
 * Redis-backed limiters (NFR-SEC-11). If Redis is briefly unavailable, an
 * in-memory insurance limiter keeps protection on for this instance.
 */
function make(keyPrefix: string, points: number, duration: number, blockDuration = 0) {
  return new RateLimiterRedis({
    storeClient: redis(),
    keyPrefix: `rl:${keyPrefix}`,
    points,
    duration,
    blockDuration,
    insuranceLimiter: new RateLimiterMemory({ points, duration, blockDuration }),
  });
}

let limiters: ReturnType<typeof build> | undefined;
function build() {
  return {
    loginIp: make('login_ip', 50, 15 * 60),
    loginFailEmail: make('login_fail_email', 10, 60 * 60, 15 * 60),
    registerIp: make('register_ip', 5, 60 * 60),
    publicTokenIp: make('token_ip', 30, 15 * 60),
  };
}
export const rl = () => (limiters ??= build());

export function tooMany(res: unknown): never {
  const seconds = res instanceof RateLimiterRes ? Math.ceil(res.msBeforeNext / 1000) : 60;
  throw new AppError(429, 'RATE_LIMITED', `Too many attempts. Please try again in ${Math.ceil(seconds / 60)} minute(s).`, {
    retryAfterSeconds: seconds,
  });
}

export async function consume(limiter: RateLimiterRedis, key: string, points = 1): Promise<void> {
  try {
    await limiter.consume(key, points);
  } catch (res) {
    if (res instanceof RateLimiterRes) tooMany(res);
    throw res;
  }
}

/** Throws 429 if the key is currently blocked, without consuming a point. */
export async function assertNotBlocked(limiter: RateLimiterRedis, key: string): Promise<void> {
  const res = await limiter.get(key);
  if (res && res.consumedPoints >= limiter.points) tooMany(res);
}
