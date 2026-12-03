import mongoose, { Schema, type InferSchemaType, type Types } from 'mongoose';
import { MongooseModel } from 'express-web-tools';
import { auditFields, crudConfig } from './common.js';

export const REGISTRATION_STATUSES = ['new', 'verified', 'approved', 'rejected', 'needs_info'] as const;

/** A sign-up request from the public website (FR-REG-*). */
const registrationSchema = new Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, lowercase: true, trim: true },
  phone: { type: String, trim: true, maxlength: 40 },
  company: { type: String, required: true, trim: true, maxlength: 160 },
  country: { type: String, required: true, trim: true, maxlength: 80 },
  industry: { type: String, trim: true, maxlength: 120 },
  companySize: { type: String, trim: true, maxlength: 40 },
  appsOfInterest: { type: [String], default: [] },
  message: { type: String, trim: true, maxlength: 2000 },
  consentAt: { type: Date, required: true },
  status: { type: String, enum: REGISTRATION_STATUSES, default: 'new' },
  verifyTokenHash: { type: String, select: false },
  verifyExpiresAt: { type: Date, select: false },
  verifiedAt: { type: Date },
  reviewedBy: { type: String },
  reviewedAt: { type: Date },
  reviewNote: { type: String, trim: true, maxlength: 1000 },
  workspaceId: { type: Schema.Types.ObjectId, ref: 'workspaces' },
  sourceIp: { type: String },
  ...auditFields,
});

export type RegistrationFields = InferSchemaType<typeof registrationSchema> & { _id: Types.ObjectId };

export const Registration = new MongooseModel(
    'registrations',
    registrationSchema,
    [[{ status: 1, createdAt: -1 }], [{ verifyTokenHash: 1 }, { sparse: true }], [{ email: 1 }]],
    null,
    crudConfig,
  ).model() as unknown as mongoose.Model<RegistrationFields>;
