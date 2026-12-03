import type { Request } from 'express';
import mongoose, { Types } from 'mongoose';
import type { z } from 'zod';
import { config } from '../../config/index.js';
import { AppError } from '../../lib/http.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { sendMail } from '../../lib/mailer.js';
import { audit } from '../../lib/audit.js';
import { hashPassword, passwordPolicyErrors } from '../../lib/password.js';
import { publish } from '../../events/bus.js';
import { Registration, type RegistrationFields } from '../../models/registration.js';
import { User, type ConsoleRole } from '../../models/user.js';
import { Workspace } from '../../models/workspace.js';
import { Entitlement } from '../../models/entitlement.js';
import { Application } from '../../models/application.js';
import { crudFor } from '../../lib/crud.js';
import type { approveSchema, registrationSchema, rejectSchema } from './schemas.js';

const VERIFY_TTL_MS = 48 * 3600 * 1000;
export const ACTIVATION_TTL_MS = 72 * 3600 * 1000;

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'workspace';

async function uniqueSlug(base: string): Promise<string> {
  let slug = slugify(base);
  for (let i = 2; await Workspace.exists({ slug }); i++) slug = `${slugify(base)}-${i}`;
  return slug;
}

/** FR-REG-01..04. Always resolves the same way, whether or not the email exists. */
export async function submitRegistration(input: z.infer<typeof registrationSchema>, req: Request): Promise<void> {
  if (input.website) return; // honeypot hit: pretend success

  const existingUser = await User.exists({ email: input.email });
  if (existingUser) {
    await sendMail({
      to: input.email,
      subject: 'You already have a SampGuard account',
      heading: 'You already have an account',
      lines: ['Someone (hopefully you) tried to register with this email address. You already have a SampGuard account — just sign in.'],
      action: { label: 'Sign in', url: `${config().PUBLIC_URL}/` },
    });
    return;
  }

  const token = randomToken();
  const reg = await Registration.create({
    fullName: input.fullName,
    email: input.email,
    phone: input.phone || undefined,
    company: input.company,
    country: input.country,
    industry: input.industry || undefined,
    companySize: input.companySize || undefined,
    appsOfInterest: input.appsOfInterest,
    message: input.message || undefined,
    consentAt: new Date(),
    status: 'new',
    verifyTokenHash: sha256(token),
    verifyExpiresAt: new Date(Date.now() + VERIFY_TTL_MS),
    sourceIp: req.ip,
  });
  await audit({ action: 'registration.submitted', actorEmail: input.email, targetType: 'registration', targetId: String(reg._id), req });
  await sendMail({
    to: input.email,
    subject: 'Confirm your email to continue',
    heading: `Hi ${input.fullName}, please confirm your email`,
    lines: ['Thanks for signing up for Sampledge. Confirm your email address so our team can review your request.', 'This link is valid for 48 hours.'],
    action: { label: 'Confirm email', url: `${config().PUBLIC_URL}/verify-email?token=${token}` },
  });
}

/** FR-REG-04 */
export async function verifyRegistrationEmail(token: string, req: Request): Promise<void> {
  const reg = await Registration.findOne({ verifyTokenHash: sha256(token), isDeleted: false }).select('+verifyExpiresAt');
  if (!reg || reg.status !== 'new' || !reg.verifyExpiresAt || reg.verifyExpiresAt < new Date()) {
    throw new AppError(400, 'INVALID_TOKEN', 'This confirmation link is invalid or has expired.');
  }
  reg.status = 'verified';
  reg.verifiedAt = new Date();
  reg.set('verifyTokenHash', undefined);
  await reg.save();
  await audit({ action: 'registration.verified', actorEmail: reg.email, targetType: 'registration', targetId: String(reg._id), req });
  await publish('registration.verified', { registrationId: String(reg._id) });
  await sendMail({
    to: reg.email,
    subject: 'We have received your request',
    heading: 'Thanks — your email is confirmed',
    lines: ['Our team will review your request shortly. You will receive an email with your account activation link once it is approved.'],
  });
}

async function sendActivation(user: { email: string; name: string }, token: string, workspaceName?: string) {
  await sendMail({
    to: user.email,
    subject: 'Activate your Sampledge account',
    heading: `Welcome${workspaceName ? ` to ${workspaceName}` : ''}, ${user.name}!`,
    lines: [
      'Your Sampledge account is ready. Set your password to activate it and open your Super Workspace.',
      'This link is valid for 72 hours and can be used once.',
    ],
    action: { label: 'Activate account', url: `${config().PUBLIC_URL}/activate?token=${token}` },
  });
}

/** Creates a pending user with a single-use activation token (no password is ever emailed). */
export async function createPendingUser(params: {
  email: string;
  name: string;
  phone?: string;
  workspaceId?: Types.ObjectId;
  workspaceRole?: 'owner' | 'admin' | 'member';
  consoleRole?: ConsoleRole | null;
  session?: mongoose.ClientSession;
}) {
  const token = randomToken();
  const [user] = await User.create(
    [
      {
        email: params.email,
        name: params.name,
        phone: params.phone,
        status: 'pending_activation' as const,
        memberships: params.workspaceId ? [{ workspaceId: params.workspaceId, role: params.workspaceRole ?? 'member' }] : [],
        consoleRole: params.consoleRole ?? null,
        activation: { tokenHash: sha256(token), expiresAt: new Date(Date.now() + ACTIVATION_TTL_MS) },
      },
    ],
    { session: params.session },
  );
  return { user: user!, token };
}

/** FR-REG-05/06: approve → workspace + owner user + entitlements + activation email. */
export async function approveRegistration(id: string, input: z.infer<typeof approveSchema>, req: Request, actorId: string) {
  const reg = await Registration.findOne({ _id: id, isDeleted: false });
  if (!reg) throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
  if (!['verified', 'needs_info', 'new'].includes(reg.status)) throw new AppError(409, 'INVALID_STATE', `Registration is already ${reg.status}.`);
  if (await User.exists({ email: reg.email })) throw new AppError(409, 'EMAIL_IN_USE', 'A user with this email already exists.');

  const known = new Set((await Application.find({ isDeleted: false }).select('clientId').lean()).map((a) => a.clientId));
  const unknown = input.apps.filter((a) => !known.has(a.clientId)).map((a) => a.clientId);
  if (unknown.length) throw new AppError(400, 'UNKNOWN_APPLICATION', `Unknown application(s): ${unknown.join(', ')}`);

  const session = await mongoose.startSession();
  let result: { workspaceId: string; userId: string; token: string; workspaceName: string } | undefined;
  try {
    await session.withTransaction(async () => {
      let workspaceId: Types.ObjectId;
      let workspaceName: string;
      if (input.existingWorkspaceId) {
        const ws = await Workspace.findOne({ _id: input.existingWorkspaceId, isDeleted: false }).session(session);
        if (!ws) throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
        workspaceId = ws._id as Types.ObjectId;
        workspaceName = ws.name;
      } else {
        workspaceName = input.workspaceName ?? reg.company;
        const [ws] = await Workspace.create(
          [
            {
              name: workspaceName,
              slug: await uniqueSlug(workspaceName),
              country: reg.country,
              industry: reg.industry,
              companySize: reg.companySize,
              plan: input.plan ?? 'standard',
              status: 'active',
              created: { By: actorId, From: req.ip },
            },
          ],
          { session },
        );
        workspaceId = ws!._id as Types.ObjectId;
      }

      const { user, token } = await createPendingUser({
        email: reg.email,
        name: reg.fullName,
        phone: reg.phone ?? undefined,
        workspaceId,
        workspaceRole: input.existingWorkspaceId ? 'member' : 'owner',
        session,
      });

      if (input.apps.length) {
        await Entitlement.create(
          input.apps.map((a) => ({
            workspaceId,
            clientId: a.clientId,
            userId: null,
            roles: a.roles,
            seats: a.seats ?? null,
            source: 'registration',
            createdBy: actorId,
          })),
          { session, ordered: true },
        );
      }

      reg.status = 'approved';
      reg.reviewedBy = actorId;
      reg.reviewedAt = new Date();
      reg.reviewNote = input.note;
      reg.workspaceId = workspaceId;
      await reg.save({ session });
      result = { workspaceId: String(workspaceId), userId: String(user._id), token, workspaceName };
    });
  } finally {
    await session.endSession();
  }
  if (!result) throw new Error('approval transaction did not complete');

  await sendActivation({ email: reg.email, name: reg.fullName }, result.token, result.workspaceName);
  await audit({ action: 'registration.approved', actorId, targetType: 'registration', targetId: id, req, meta: { workspaceId: result.workspaceId, apps: input.apps.map((a) => a.clientId) } });
  await publish('registration.approved', { registrationId: id, workspaceId: result.workspaceId, userId: result.userId });
  await publish('user.created', { userId: result.userId, workspaceId: result.workspaceId });
  for (const a of input.apps) await publish('entitlement.granted', { workspaceId: result.workspaceId, clientId: a.clientId, roles: a.roles });
  return { workspaceId: result.workspaceId, userId: result.userId };
}

export async function rejectRegistration(id: string, input: z.infer<typeof rejectSchema>, req: Request, actorId: string) {
  const reg = await crudFor<RegistrationFields>(Registration, req, actorId).read(id);
  if (!reg) throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
  if (reg.status === 'approved') throw new AppError(409, 'INVALID_STATE', 'Registration is already approved.');
  await crudFor<RegistrationFields>(Registration, req, actorId).update(id, { status: input.status, reviewNote: input.reason, reviewedBy: actorId, reviewedAt: new Date() });
  await sendMail(
    input.status === 'needs_info'
      ? {
          to: reg.email,
          subject: 'We need a little more information',
          heading: 'A quick question about your sign-up',
          lines: [input.reason, 'Please reply to this email with the details.'],
        }
      : {
          to: reg.email,
          subject: 'Update on your Sampledge sign-up',
          heading: 'About your sign-up request',
          lines: ['Thank you for your interest in Sampledge. We are unable to approve your request at this time.', input.reason],
        },
  );
  await audit({ action: `registration.${input.status}`, actorId, targetType: 'registration', targetId: id, req });
}

/** FR-REG-06: set password with the single-use activation token. */
export async function activateAccount(token: string, password: string, req: Request): Promise<void> {
  const user = await User.findOne({ 'activation.tokenHash': sha256(token) }).select('+activation.tokenHash +activation.expiresAt');
  if (!user || user.status !== 'pending_activation' || !user.activation?.expiresAt || user.activation.expiresAt < new Date()) {
    throw new AppError(400, 'INVALID_TOKEN', 'This activation link is invalid or has expired. Ask your administrator to send a new one.');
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
  await sendActivation(user, token);
  await audit({ action: 'user.activation_resent', actorId, targetType: 'user', targetId: userId, req });
}
