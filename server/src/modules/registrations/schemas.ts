import { z } from 'zod';
import { PASSWORD_MAX } from '../../lib/password.js';

export const registrationSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: z.string().trim().max(40).optional().or(z.literal('')),
  company: z.string().trim().min(2).max(160),
  country: z.string().trim().min(2).max(80),
  industry: z.string().trim().max(120).optional().or(z.literal('')),
  companySize: z.string().trim().max(40).optional().or(z.literal('')),
  appsOfInterest: z.array(z.string().trim().max(80)).max(20).default([]),
  message: z.string().trim().max(2000).optional().or(z.literal('')),
  consent: z.literal(true, { message: 'Please accept the terms and privacy policy.' }),
  /** Honeypot: real users never fill this hidden field. */
  website: z.string().max(0).optional().or(z.literal('')),
});

export const tokenSchema = z.object({ token: z.string().min(20).max(200) });

export const activationSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(1).max(PASSWORD_MAX),
});

export const approveSchema = z.object({
  workspaceName: z.string().trim().min(2).max(160).optional(),
  existingWorkspaceId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
  plan: z.string().trim().max(40).optional(),
  apps: z
    .array(
      z.object({
        clientId: z.string().trim().min(2).max(80),
        roles: z.array(z.string().trim().min(1).max(60)).min(1).max(20),
        seats: z.number().int().min(0).max(100000).nullable().optional(),
      }),
    )
    .max(50)
    .default([]),
  note: z.string().trim().max(1000).optional(),
});

export const rejectSchema = z.object({
  reason: z.string().trim().min(2).max(1000),
  status: z.enum(['rejected', 'needs_info']).default('rejected'),
});
