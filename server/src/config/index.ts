import { z } from 'zod';

/**
 * The ONLY place that reads process.env. Validated at boot; the server refuses
 * to start with missing or invalid configuration.
 */
const csv = (v: string) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  PORT: z.coerce.number().int().positive().default(4000),
  PUBLIC_URL: z
    .string()
    .url()
    .transform((v) => v.replace(/\/+$/, '')),
  ISSUER_URL: z
    .string()
    .url()
    .optional()
    .transform((v) => v?.replace(/\/+$/, '')),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  MONGODB_URI: z.string().min(1),
  REDIS_URL: z.string().min(1),
  NATS_URL: z.string().optional().default(''),
  NATS_TOKEN: z.string().optional().default(''),
  MASTER_KEY: z.string().min(16, 'MASTER_KEY must be a long random value (openssl rand -base64 32)'),
  COOKIE_SECRETS: z
    .string()
    .min(16)
    .transform(csv)
    .refine((a) => a.length > 0 && a.every((s) => s.length >= 16), 'each cookie secret must be at least 16 characters'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  MAIL_FROM: z.string().optional().default('SampGuard <no-reply@localhost>'),
  CAPTCHA_SECRET: z.string().optional().default(''),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  BOOTSTRAP_ADMIN_EMAIL: z.string().email().optional().or(z.literal('')).default(''),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().optional().default(''),
});

export type Config = z.infer<typeof schema> & { ISSUER_URL: string };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  const cfg = parsed.data;
  return { ...cfg, ISSUER_URL: cfg.ISSUER_URL ?? `${cfg.PUBLIC_URL}/oidc` };
}

let current: Config | undefined;

export function config(): Config {
  if (!current) current = loadConfig();
  return current;
}

/** Test helper */
export function setConfig(cfg: Config): void {
  current = cfg;
}

export const isProduction = () => config().NODE_ENV === 'production';
