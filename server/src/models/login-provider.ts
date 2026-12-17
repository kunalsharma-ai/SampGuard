import mongoose, { Schema, type InferSchemaType, type Types } from 'mongoose';

export const PROVIDER_TYPES = ['password', 'google', 'microsoft', 'linkedin', 'apple', 'facebook', 'github', 'x', 'zoho', 'oidc'] as const;
export type ProviderType = (typeof PROVIDER_TYPES)[number];

/**
 * A way to sign in, managed in the Admin Console (FR-LM-*).
 * The client secret (or Apple private key) is stored AES-256-GCM encrypted
 * (`secretEnc`), never selected by default and never returned by the API.
 */
const loginProviderSchema = new Schema(
  {
    key: { type: String, required: true, trim: true, lowercase: true }, // used in URLs: google, microsoft, acme-sso …
    type: { type: String, enum: PROVIDER_TYPES, required: true },
    displayName: { type: String, required: true, trim: true, maxlength: 60 },
    enabled: { type: Boolean, default: false },
    order: { type: Number, default: 100 },
    allowSignup: { type: Boolean, default: true }, // may create a new user on first sign-in
    clientId: { type: String, trim: true, maxlength: 300 },
    secretEnc: { type: String, select: false },
    secretUpdatedAt: { type: Date },
    settings: {
      tenant: { type: String, trim: true, maxlength: 100 }, // microsoft: common | organizations | <tenant id>
      teamId: { type: String, trim: true, maxlength: 20 }, // apple
      keyId: { type: String, trim: true, maxlength: 20 }, // apple
      dataCenter: { type: String, trim: true, maxlength: 10 }, // zoho: com | in | eu | com.au | jp | ca | sa | uk
      issuer: { type: String, trim: true, maxlength: 300 }, // generic oidc
      scopes: { type: String, trim: true, maxlength: 300 }, // generic oidc override
      trustEmail: { type: Boolean, default: false }, // treat emails as verified (only for your own company IdP)
    },
    createdBy: { type: String },
    updatedBy: { type: String },
  },
  { timestamps: true, collection: 'login_providers' },
);

loginProviderSchema.index({ key: 1 }, { unique: true });
loginProviderSchema.set('toJSON', {
  versionKey: false,
  transform: (_d: unknown, ret: Record<string, unknown>) => {
    ret.id = String(ret._id);
    delete ret._id;
    ret.hasSecret = Boolean(ret.secretEnc) || Boolean(ret.secretUpdatedAt);
    delete ret.secretEnc;
    return ret;
  },
});

export type LoginProviderFields = InferSchemaType<typeof loginProviderSchema> & { _id: Types.ObjectId };
export const LoginProvider = mongoose.model('login_providers', loginProviderSchema);
