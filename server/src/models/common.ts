/**
 * Audit sub-documents written by express-web-tools' CrudController when
 * `auditEnforce` is enabled. They must be declared in the schema, otherwise
 * Mongoose strict mode silently drops them.
 */
export const auditFields = {
  created: { By: { type: String }, From: { type: String } },
  updated: { By: { type: String }, From: { type: String } },
  deleted: { At: { type: Date }, By: { type: String } },
};

export const crudConfig = {
  softDelete: true,
  multitenant: false,
  auditEnforce: true,
  timestamps: true,
  allowSystemFieldUpdates: false,
} as const;

/**
 * Note: express-web-tools' MongooseModel rebuilds the schema from `schema.obj`,
 * so schema options (toJSON transforms etc.) set on the original schema are
 * dropped. Serialise documents explicitly in services instead.
 */
