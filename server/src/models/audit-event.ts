import mongoose, { Schema, type InferSchemaType } from 'mongoose';

/** Append-only audit log (FR-CON-09, NFR-PR-04). Never store secrets here. */
const auditEventSchema = new Schema(
  {
    action: { type: String, required: true },
    result: { type: String, enum: ['success', 'failure'], default: 'success' },
    actorId: { type: String, default: null },
    actorEmail: { type: String, default: null },
    targetType: { type: String, default: null },
    targetId: { type: String, default: null },
    clientId: { type: String, default: null },
    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
    meta: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'audit_events' },
);

auditEventSchema.index({ createdAt: -1 });
auditEventSchema.index({ action: 1, createdAt: -1 });
auditEventSchema.index({ actorId: 1, createdAt: -1 });
auditEventSchema.set('toJSON', {
  versionKey: false,
  transform: (_d: unknown, ret: Record<string, unknown>) => {
    ret.id = String(ret._id);
    delete ret._id;
    return ret;
  },
});

export type AuditEventFields = InferSchemaType<typeof auditEventSchema>;
export const AuditEvent = mongoose.model('audit_events', auditEventSchema);
