import type { Request } from 'express';
import { z } from 'zod';
import { config } from '../../config/index.js';
import { AppError } from '../../lib/http.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { sendMail } from '../../lib/mailer.js';
import { audit } from '../../lib/audit.js';
import { hashPassword, passwordPolicyErrors, PASSWORD_MAX } from '../../lib/password.js';
import { publish } from '../../events/bus.js';
import { User, type ConsoleRole, type UserDoc } from '../../models/user.js';

export const ACTIVATION_TTL_MS = 72 * 3600 * 1000;

export const signupSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  website: z.string().max(500).optional(), // honeypot: bots fill it; signup() then silently does nothing
});
export const tokenSchema = z.object({ token: z.string().min(20).max(200) });
export const activationSchema = z.object({ token: z.string().min(20).max(200), password: z.string().min(1).max(PASSWORD_MAX) });

/** Creates a pending user with a single-use activation token (no password is ever emailed). */
export async function createPendingUser(params: { email: string; name: string; consoleRole?: ConsoleRole | null }): Promise<{ user: UserDoc; token: string }> {
  const token = randomToken();
  const user = await User.create({
    email: params.email,
    name: params.name,
    status: 'pending_activation',
    emailVerified: false,
    consoleRole: params.consoleRole ?? null,
    activation: { tokenHash: sha256(token), expiresAt: new Date(Date.now() + ACTIVATION_TTL_MS) },
  });
  return { user, token };
}

export const activationUrl = (token: string) => `${config().PUBLIC_URL}/activate?token=${token}`;

/**
 * Self sign-up with email: we only collect name + email, then email a link to
 * set the password (this also proves the email). Same answer whether or not the
 * email exists (no account enumeration). Which apps the person may open is
 * decided per app (open / restricted), not here.
 */
export async function signup(input: z.infer<typeof signupSchema>, req: Request): Promise<void> {
  if (input.website) return;
  const existing = await User.findOne({ email: input.email });
  if (existing) {
    await sendMail({
      to: input.email,
      subject: 'You already have a Sampledge account',
      heading: 'You already have an account',
      lines: ['Someone (hopefully you) tried to sign up with this email address. You already have an account — just sign in.'],
      action: { label: 'Sign in', url: `${config().PUBLIC_URL}/` },
    });
    return;
  }
  const { user, token } = await createPendingUser({ email: input.email, name: input.name });
  await audit({ action: 'user.signed_up', actorId: String(user._id), actorEmail: user.email, targetType: 'user', targetId: String(user._id), req, meta: { method: 'password' } });
  await sendMail({
    to: user.email,
    subject: 'Confirm your email and set your password',
    heading: `Hi ${user.name}, welcome to Sampledge`,
    lines: ['Confirm your email address and choose a password. This link is valid for 72 hours and can be used once.'],
    action: { label: 'Set password', url: activationUrl(token) },
  });
  await publish('user.created', { userId: String(user._id), source: 'signup' });
}

/** Set the password with the single-use activation token (sign-up or invitation). */
export async function activateAccount(token: string, password: string, req: Request): Promise<void> {
  const user = await User.findOne({ 'activation.tokenHash': sha256(token) }).select('+activation.tokenHash +activation.expiresAt');
  if (!user || user.status !== 'pending_activation' || !user.activation?.expiresAt || user.activation.expiresAt < new Date()) {
    throw new AppError(400, 'INVALID_TOKEN', 'This link is invalid or has expired. Sign up again or ask your administrator for a new invitation.');
  }
  const errors = passwordPolicyErrors(password, { email: user.email, name: user.name });
  if (errors.length) throw new AppError(400, 'WEAK_PASSWORD', errors[0]!, errors);
  user.passwordHash = await hashPassword(password);
  user.status = 'active';
  user.emailVerified = true;
  user.set('activation', undefined);
  await user.save();
  await audit({ action: 'user.activated', actorId: String(user._id), actorEmail: user.email, targetType: 'user', targetId: String(user._id), req });
  await publish('user.updated', { userId: String(user._id), changed: ['status'] });
}

/** Re-issue an activation link for a pending user (admin action). */
export async function resendActivation(userId: string, req: Request, actorId: string): Promise<void> {
  const user = await User.findById(userId);
  if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found.');
  if (user.status !== 'pending_activation') throw new AppError(409, 'INVALID_STATE', 'User is already activated.');
  const token = randomToken();
  user.set('activation', { tokenHash: sha256(token), expiresAt: new Date(Date.now() + ACTIVATION_TTL_MS) });
  await user.save();
  await sendMail({
    to: user.email,
    subject: 'Your new activation link',
    heading: `Hi ${user.name}`,
    lines: ['Here is a new link to set your password. It is valid for 72 hours and can be used once.'],
    action: { label: 'Set password', url: activationUrl(token) },
  });
  await audit({ action: 'user.activation_resent', actorId, targetType: 'user', targetId: userId, req });
}
