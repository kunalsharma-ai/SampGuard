import mongoose, { Schema, type InferSchemaType, type Types } from 'mongoose';

/**
 * IP block rule (FR-SEC-07/08).
 * - scope "all":   the IPs/ranges cannot use SampGuard's browser-facing pages at all.
 * - scope "users": the IPs/ranges cannot sign in to the listed users' accounts
 *                  (one user or many users in one rule).
 * Entries are single IPs or CIDR ranges, IPv4 or IPv6.
 */
const ipBlockSchema = new Schema(
  {
    entries: { type: [String], required: true },
    scope: { type: String, enum: ['all', 'users'], required: true },
    userIds: { type: [Schema.Types.ObjectId], ref: 'users', default: [] },
    reason: { type: String, trim: true, maxlength: 500, default: '' },
    status: { type: String, enum: ['active', 'removed'], default: 'active' },
    expiresAt: { type: Date, default: null },
    createdBy: { type: String, required: true },
    removedBy: { type: String, default: null },
    removedAt: { type: Date, default: null },
    hits: { type: Number, default: 0 },
    lastHitAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'ip_blocks' },
);

ipBlockSchema.index({ status: 1, expiresAt: 1 });
ipBlockSchema.index({ userIds: 1, status: 1 });
ipBlockSchema.set('toJSON', {
  versionKey: false,
  transform: (_d: unknown, ret: Record<string, unknown>) => {
    ret.id = String(ret._id);
    delete ret._id;
    return ret;
  },
});

export type IpBlockFields = InferSchemaType<typeof ipBlockSchema> & { _id: Types.ObjectId };
export const IpBlock = mongoose.model('ip_blocks', ipBlockSchema);
