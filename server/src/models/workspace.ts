import mongoose, { Schema, type InferSchemaType, type Types } from 'mongoose';
import { MongooseModel } from 'express-web-tools';
import { auditFields, crudConfig } from './common.js';

/** A client company (tenant). CRUD via express-web-tools. */
const workspaceSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 160 },
  slug: { type: String, required: true, lowercase: true, trim: true },
  country: { type: String, trim: true, maxlength: 80 },
  industry: { type: String, trim: true, maxlength: 120 },
  companySize: { type: String, trim: true, maxlength: 40 },
  plan: { type: String, trim: true, default: 'standard' },
  status: { type: String, enum: ['active', 'suspended'], default: 'active' },
  ...auditFields,
});

export type WorkspaceFields = InferSchemaType<typeof workspaceSchema> & { _id: Types.ObjectId };

export const Workspace = new MongooseModel('workspaces', workspaceSchema, [[{ slug: 1 }, { unique: true }]], null, crudConfig).model() as unknown as mongoose.Model<WorkspaceFields>;
