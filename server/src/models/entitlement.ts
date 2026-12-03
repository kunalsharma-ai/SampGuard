import mongoose, { Schema, type InferSchemaType } from 'mongoose';

/**
 * Grants a workspace (all members, or one user) access to an application with roles.
 * Checked on every authorization and token refresh (FR-ENT-04).
 */
const entitlementSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'workspaces', required: true },
    clientId: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'users', default: null },
    roles: { type: [String], default: ['User'] },
    seats: { type: Number, min: 0, default: null },
    status: { type: String, enum: ['active', 'revoked'], default: 'active' },
    source: { type: String, enum: ['manual', 'registration', 'billing', 'scim'], default: 'manual' },
    validUntil: { type: Date, default: null },
    createdBy: { type: String },
  },
  { timestamps: true, collection: 'entitlements' },
);

entitlementSchema.index({ workspaceId: 1, clientId: 1, userId: 1, status: 1 });
entitlementSchema.set('toJSON', {
  versionKey: false,
  transform: (_d: unknown, ret: Record<string, unknown>) => {
    ret.id = String(ret._id);
    delete ret._id;
    return ret;
  },
});

export type EntitlementFields = InferSchemaType<typeof entitlementSchema>;
export const Entitlement = mongoose.model('entitlements', entitlementSchema);
