import type { Request } from 'express';
import { AuditEvent } from '../models/audit-event.js';
import { logger } from './logger.js';

export interface AuditInput {
  action: string;
  result?: 'success' | 'failure';
  actorId?: string | null;
  actorEmail?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  clientId?: string | null;
  meta?: Record<string, unknown>;
  req?: Request;
}

/** Writes an audit event. Failures are logged but never break the request. */
export async function audit(input: AuditInput): Promise<void> {
  try {
    await AuditEvent.create({
      action: input.action,
      result: input.result ?? 'success',
      actorId: input.actorId ?? null,
      actorEmail: input.actorEmail ?? null,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      clientId: input.clientId ?? null,
      ip: input.req?.ip ?? null,
      userAgent: input.req?.get('user-agent')?.slice(0, 300) ?? null,
      meta: input.meta ?? {},
    });
  } catch (err) {
    logger.error({ err: (err as Error).message, action: input.action }, 'failed to write audit event');
  }
}
