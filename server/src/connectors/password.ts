import { Strategy as LocalStrategy } from 'passport-local';
import { User } from '../models/user.js';
import { verifyAgainstDummy, verifyPassword } from '../lib/password.js';
import type { AuthConnector, NormalisedProfile } from './types.js';

/**
 * Email + password (FR-LM-01). Uniform failure for unknown email, wrong
 * password, inactive account — no account enumeration (AGENTS.md §4.6).
 */
export const passwordConnector: AuthConnector = {
  id: 'password',
  label: 'Email and password',
  type: 'credentials',
  strategy() {
    return new LocalStrategy({ usernameField: 'email', passwordField: 'password', session: false }, (email, password, done) => {
      (async () => {
        const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select('+passwordHash');
        if (!user?.passwordHash) {
          await verifyAgainstDummy(password);
          return done(null, false);
        }
        const valid = await verifyPassword(user.passwordHash, password);
        if (!valid || user.status !== 'active') return done(null, false);
        const profile: NormalisedProfile = {
          userId: String(user._id),
          email: user.email,
          emailVerified: Boolean(user.emailVerified),
          name: user.name,
        };
        return done(null, profile);
      })().catch((err: unknown) => done(err));
    });
  },
};
