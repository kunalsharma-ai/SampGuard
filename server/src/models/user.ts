import mongoose, { Schema, type InferSchemaType, type HydratedDocument, type Types } from 'mongoose';

export const USER_STATUSES = ['pending_activation', 'active', 'locked', 'disabled'] as const;
/** Internal admins of SampGuard itself. Everyone else has consoleRole = null. */
export const CONSOLE_ROLES = ['super_admin', 'admin', 'viewer'] as const;
export type ConsoleRole = (typeof CONSOLE_ROLES)[number];

/** A linked external login (Google, Microsoft, …). One user can have several. */
const identitySchema = new Schema(
  {
    provider: { type: String, required: true }, // LoginProvider.key
    subject: { type: String, required: true }, // the provider's stable user id
    email: { type: String, lowercase: true, trim: true },
    emailVerified: { type: Boolean, default: false },
    linkedAt: { type: Date, default: () => new Date() },
    lastUsedAt: { type: Date },
  },
  { _id: false },
);

/**
 * A person who can sign in. Business data (companies, panels, profile fields)
 * belongs to the consumer apps, not here.
 *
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
    avatarUrl: { type: String, trim: true, maxlength: 1000 },
    // As given by a social / company provider (OIDC given_name / family_name).
    givenName: { type: String, trim: true, maxlength: 80 },
    familyName: { type: String, trim: true, maxlength: 80 },
    identities: { type: [identitySchema], default: [] },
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
userSchema.index({ 'identities.provider': 1, 'identities.subject': 1 }, { unique: true, partialFilterExpression: { 'identities.subject': { $exists: true } } });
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
