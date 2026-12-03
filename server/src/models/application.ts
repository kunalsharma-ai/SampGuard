import mongoose, { Schema, type InferSchemaType, type Types } from 'mongoose';
import { MongooseModel } from 'express-web-tools';
import { auditFields, crudConfig } from './common.js';

export const APP_TYPES = ['web', 'spa', 'native', 'machine'] as const;
export const APP_STATUSES = ['draft', 'active', 'maintenance', 'retired'] as const;

/**
 * A connected application = an OIDC client. Adding one in the console makes it
 * usable immediately (the OIDC adapter reads clients from this collection).
 * The client secret is stored ONLY as a SHA-256 hash (secret shown once).
 */
const applicationSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  clientId: { type: String, required: true, trim: true },
  description: { type: String, trim: true, maxlength: 500 },
  logoUrl: { type: String, trim: true },
  launchUrl: { type: String, trim: true },
  type: { type: String, enum: APP_TYPES, default: 'web' },
  status: { type: String, enum: APP_STATUSES, default: 'draft' },
  redirectUris: { type: [String], default: [] },
  postLogoutRedirectUris: { type: [String], default: [] },
  backchannelLogoutUri: { type: String, trim: true },
  roles: { type: [String], default: ['User'] },
  allowClientCredentials: { type: Boolean, default: false },
  secretHash: { type: String, select: false },
  secretRotatedAt: { type: Date },
  ...auditFields,
});

export type ApplicationFields = InferSchemaType<typeof applicationSchema> & { _id: Types.ObjectId };

export const Application = new MongooseModel('applications', applicationSchema, [[{ clientId: 1 }, { unique: true }]], null, crudConfig).model() as unknown as mongoose.Model<ApplicationFields>;
