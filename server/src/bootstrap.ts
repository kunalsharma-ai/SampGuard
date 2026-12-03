import { Application } from './models/application.js';
import { User } from './models/user.js';
import { hashPassword, passwordPolicyErrors } from './lib/password.js';
import { logger } from './lib/logger.js';
import type { Config } from './config/index.js';

/** The Sampledge product family, pre-registered as draft applications (FR-APP-09). */
export const DEFAULT_APPS = [
  { clientId: 'sampforce', name: 'SampForce', description: 'Sales management', roles: ['Admin', 'Manager', 'User'] },
  { clientId: 'sampbidx', name: 'SampBidx', description: 'Market research bidding management', roles: ['Admin', 'Bid Manager', 'Viewer'] },
  { clientId: 'sampcrew', name: 'SampCrew', description: 'HR management', roles: ['Admin', 'HR Manager', 'Employee'] },
  { clientId: 'sampcode', name: 'SampCode', description: 'Programming / survey scripting', roles: ['Admin', 'Developer', 'Viewer'] },
  { clientId: 'sampconnect', name: 'SampConnect', description: 'Communication and chat', roles: ['Admin', 'User'] },
  { clientId: 'samptrek', name: 'SampTrek', description: 'Project management', roles: ['Admin', 'Project Manager', 'Member'] },
  { clientId: 'sampaudience', name: 'SampAudience', description: 'DIY sample', roles: ['Admin', 'Researcher', 'Viewer'] },
  { clientId: 'talk2tax', name: 'Talk2Tax', description: 'Finance and accounts', roles: ['Admin', 'Accountant', 'Viewer'] },
] as const;

/**
 * Idempotent start-up tasks:
 *  1. Register the Samp* apps as drafts (no redirect URIs, no secret — an admin
 *     configures them in the console before they can be used).
 *  2. If no super admin exists and BOOTSTRAP_ADMIN_* are set, create one.
 */
export async function bootstrap(cfg: Config): Promise<void> {
  for (const app of DEFAULT_APPS) {
    await Application.updateOne(
      { clientId: app.clientId },
      {
        $setOnInsert: {
          ...app,
          roles: [...app.roles],
          type: 'web',
          status: 'draft',
          redirectUris: [],
          postLogoutRedirectUris: [],
          isActive: true,
          isDeleted: false,
          sortOrder: 0,
          created: { By: 'system', From: 'bootstrap' },
        },
      },
      { upsert: true },
    );
  }

  if (await User.exists({ consoleRole: 'super_admin' })) return;
  if (!cfg.BOOTSTRAP_ADMIN_EMAIL || !cfg.BOOTSTRAP_ADMIN_PASSWORD) {
    logger.warn('No super admin exists. Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD and restart to create one.');
    return;
  }
  const email = cfg.BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
  const errors = passwordPolicyErrors(cfg.BOOTSTRAP_ADMIN_PASSWORD, { email });
  if (errors.length) {
    logger.error({ errors }, 'BOOTSTRAP_ADMIN_PASSWORD does not meet the password policy — super admin not created');
    return;
  }
  const passwordHash = await hashPassword(cfg.BOOTSTRAP_ADMIN_PASSWORD);
  await User.updateOne(
    { email },
    { $set: { consoleRole: 'super_admin', status: 'active', emailVerified: true, passwordHash }, $setOnInsert: { email, name: 'Super Admin', memberships: [] } },
    { upsert: true },
  );
  logger.info({ email }, 'Bootstrap super admin created — change the password after first sign-in and remove BOOTSTRAP_ADMIN_PASSWORD from .env');
}
