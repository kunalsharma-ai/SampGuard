import { Redis } from 'ioredis';
import { logger } from '../lib/logger.js';

let client: Redis | undefined;

export function connectRedis(url: string): Redis {
  client = new Redis(url, { maxRetriesPerRequest: 2, enableOfflineQueue: false, lazyConnect: false });
  client.on('error', (err) => logger.error({ err: err.message }, 'Redis error'));
  client.on('ready', () => logger.info('Redis connected'));
  return client;
}

export function redis(): Redis {
  if (!client) throw new Error('Redis is not connected');
  return client;
}

export async function redisReady(): Promise<boolean> {
  try {
    return (await client?.ping()) === 'PONG';
  } catch {
    return false;
  }
}
