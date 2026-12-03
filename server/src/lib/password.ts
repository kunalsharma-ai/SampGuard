import argon2 from 'argon2';

/** Argon2id parameters (OWASP: m ≥ 19 MiB, t ≥ 2, p = 1). */
const OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
} as const;

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;
/**
 * Spend the same time as a real verification when the account does not exist,
 * so response timing does not reveal which emails are registered.
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hashPassword('sampguard-dummy-password-for-timing');
  await verifyPassword(await dummyHash, password);
  return false;
}

/** Basic policy per NIST SP 800-63B: length-based, no composition rules. */
export function passwordPolicyErrors(password: string, context: { email?: string; name?: string } = {}): string[] {
  const errors: string[] = [];
  if (password.length < PASSWORD_MIN) errors.push(`Password must be at least ${PASSWORD_MIN} characters.`);
  if (password.length > PASSWORD_MAX) errors.push(`Password must be at most ${PASSWORD_MAX} characters.`);
  const lower = password.toLowerCase();
  const local = context.email?.split('@')[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) errors.push('Password must not contain your email name.');
  if (/^(.)\1+$/.test(password)) errors.push('Password must not be a single repeated character.');
  if (COMMON.has(lower)) errors.push('This password is too common.');
  return errors;
}

// Small built-in deny list; a full breached-password check is planned (NFR-SEC-03).
const COMMON = new Set([
  'password123',
  'password1234',
  'qwerty12345',
  '1234567890',
  '12345678910',
  'iloveyou123',
  'welcome@123',
  'admin@12345',
  'sampledge123',
  'sampguard123',
]);
