import { connect, JSONCodec, type JetStreamClient, type NatsConnection } from 'nats';
import { randomUUID } from 'node:crypto';
import { logger } from '../lib/logger.js';

/**
 * Event bus on NATS JetStream (stream SAMPGUARD, subjects sampguard.>).
 * Payloads carry IDs only — never secrets or full PII (Developer Guide §8).
 * If NATS is not configured, events are skipped with a debug log.
 */
export type EventName =
  | 'user.created'
  | 'user.updated'
  | 'user.disabled'
  | 'user.enabled'
  | 'entitlement.granted'
  | 'entitlement.revoked'
  | 'session.revoked'
  | 'registration.verified'
  | 'registration.approved'
  | 'application.created'
  | 'application.updated';

const codec = JSONCodec();
let nc: NatsConnection | undefined;
let js: JetStreamClient | undefined;

export async function connectBus(url: string, token: string): Promise<void> {
  if (!url) {
    logger.warn('NATS_URL not set — events will not be published');
    return;
  }
  nc = await connect({ servers: url, token: token || undefined, name: 'sampguard-server' });
  const jsm = await nc.jetstreamManager();
  try {
    await jsm.streams.info('SAMPGUARD');
  } catch {
    await jsm.streams.add({ name: 'SAMPGUARD', subjects: ['sampguard.>'], max_age: 7 * 24 * 3600 * 1e9 });
  }
  js = nc.jetstream();
  logger.info('NATS JetStream connected');
}

export async function publish(event: EventName, payload: Record<string, unknown>): Promise<void> {
  if (!js) {
    logger.debug({ event }, 'event skipped (bus not connected)');
    return;
  }
  const envelope = { eventId: randomUUID(), event, occurredAt: new Date().toISOString(), data: payload };
  try {
    await js.publish(`sampguard.${event}`, codec.encode(envelope), { msgID: envelope.eventId });
  } catch (err) {
    logger.error({ err: (err as Error).message, event }, 'failed to publish event');
  }
}

export async function closeBus(): Promise<void> {
  await nc?.drain();
}

export const busReady = () => (nc ? !nc.isClosed() : true);
