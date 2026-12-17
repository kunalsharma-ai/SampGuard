import mongoose, { Schema, type InferSchemaType, type Types } from 'mongoose';

export const ACCESS_STATUSES = ['active', 'requested', 'revoked'] as const;
export type AccessStatus = (typeof ACCESS_STATUSES)[number];

/**
 * Which user may use which consumer app, with which app roles.
 * - active:    may sign in
 * - requested: tried to sign in to a restricted app; waiting for an admin
 * - revoked:   explicitly removed (wins over an "open" app policy)
 * Checked on every authorization, token issue and refresh.
 */
const appAccessSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'users', required: true },
    clientId: { type: String, required: true },
    status: { type: String, enum: ACCESS_STATUSES, default: 'active' },
    roles: { type: [String], default: [] },
    source: { type: String, enum: ['admin', 'self', 'invite'], default: 'admin' },
    validUntil: { type: Date, default: null },
    updatedBy: { type: String },
  },
  { timestamps: true, collection: 'app_access' },
);

appAccessSchema.index({ userId: 1, clientId: 1 }, { unique: true });
appAccessSchema.index({ clientId: 1, status: 1 });
appAccessSchema.set('toJSON', {
  versionKey: false,
  transform: (_d: unknown, ret: Record<string, unknown>) => {
    ret.id = String(ret._id);
    delete ret._id;
    return ret;
  },
});

export type AppAccessFields = InferSchemaType<typeof appAccessSchema> & { _id: Types.ObjectId };
export const AppAccess = mongoose.model('app_access', appAccessSchema);
