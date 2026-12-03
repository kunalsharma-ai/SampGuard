import mongoose, { Schema, type InferSchemaType, type HydratedDocument, type Types } from 'mongoose';

export const USER_STATUSES = ['pending_activation', 'active', 'locked', 'disabled'] as const;
export const WORKSPACE_ROLES = ['owner', 'admin', 'member'] as const;
export const CONSOLE_ROLES = ['super_admin', 'security_admin', 'support_admin', 'read_only'] as const;
export type ConsoleRole = (typeof CONSOLE_ROLES)[number];

const membershipSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'workspaces', required: true },
    role: { type: String, enum: WORKSPACE_ROLES, default: 'member' },
  },
  { _id: false },
);

/**
 * Users are modelled with plain Mongoose (not express-web-tools) because admin
 * screens must list disabled users and the CRUD helper always filters isActive.
 * passwordHash is never selected by default and never returned by the API.
 */
const userSchema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 40 },
    status: { type: String, enum: USER_STATUSES, default: 'pending_activation', index: true },
    emailVerified: { type: Boolean, default: false },
    passwordHash: { type: String, select: false },
    memberships: { type: [membershipSchema], default: [] },
    consoleRole: { type: String, enum: [...CONSOLE_ROLES, null], default: null },
    activation: {
      tokenHash: { type: String, select: false },
      expiresAt: { type: Date, select: false },
    },
    lastLoginAt: { type: Date },
    disabledReason: { type: String },
  },
  { timestamps: true, collection: 'users' },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ 'memberships.workspaceId': 1 });
userSchema.index({ 'activation.tokenHash': 1 }, { sparse: true });

userSchema.set('toJSON', {
  versionKey: false,
  transform: (_doc: unknown, ret: Record<string, unknown>) => {
    ret.id = String(ret._id);
    delete ret._id;
    delete ret.passwordHash;
    delete ret.activation;
    return ret;
  },
});

export type UserFields = InferSchemaType<typeof userSchema> & { _id: Types.ObjectId };
export type UserDoc = HydratedDocument<UserFields>;
export const User = mongoose.model('users', userSchema);
