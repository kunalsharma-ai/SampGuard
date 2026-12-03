import type { NextFunction, Request, Response } from 'express';
import { createLocalJWKSet, jwtVerify, type JWK, type JWTPayload } from 'jose';
import { AppError } from '../lib/http.js';
import { User, type UserDoc, type ConsoleRole } from '../models/user.js';
import { CONSOLE_CLIENT_ID, RESOURCE_SCOPE, resourceFor } from '../oidc/built-in-clients.js';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: { user: UserDoc; token: JWTPayload };
  }
}

const PRIVATE_PARTS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'k'] as const;

let jwks: ReturnType<typeof createLocalJWKSet> | undefined;
let issuer = '';

/** Public JWKS derived from the provider's signing keys (no network call). */
export function configureTokenVerification(privateJwks: JWK[], iss: string): void {
  const keys = privateJwks.map((k) => {
    const pub: Record<string, unknown> = { ...k };
    for (const p of PRIVATE_PARTS) delete pub[p];
    return pub as JWK;
  });
  jwks = createLocalJWKSet({ keys });
  issuer = iss;
}

/**
 * Accepts a SampGuard JWT access token issued to `clientId` (audience
 * urn:sampguard:app:<clientId>) and re-checks the user in the database, so a
 * disabled user is rejected even while an old token is still unexpired.
 */
export function requireToken(clientId: string) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const header = req.get('authorization') ?? '';
      const [scheme, value] = header.split(' ');
      if (scheme?.toLowerCase() !== 'bearer' || !value) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in.');
      if (!jwks) throw new Error('token verification not configured');

      let payload: JWTPayload;
      try {
        ({ payload } = await jwtVerify(value, jwks, { issuer, audience: resourceFor(clientId), typ: 'at+jwt' }));
      } catch {
        throw new AppError(401, 'INVALID_TOKEN', 'Your session has expired. Please sign in again.');
      }
      const scopes = String(payload.scope ?? '').split(' ');
      if (!scopes.includes(RESOURCE_SCOPE)) throw new AppError(403, 'INSUFFICIENT_SCOPE', 'Token is missing the access scope.');

      const user = payload.sub ? await User.findById(payload.sub) : null;
      if (!user || user.status !== 'active') throw new AppError(401, 'INVALID_TOKEN', 'Your account is not active.');
      req.auth = { user, token: payload };
      next();
    } catch (err) {
      next(err);
    }
  };
}

const RANK: Record<ConsoleRole, number> = { read_only: 1, support_admin: 2, security_admin: 3, super_admin: 4 };

/** Console access with a minimum console role (FR-CON-08). */
export function requireAdmin(min: ConsoleRole = 'read_only') {
  const tokenCheck = requireToken(CONSOLE_CLIENT_ID);
  return (req: Request, res: Response, next: NextFunction) => {
    tokenCheck(req, res, (err?: unknown) => {
      if (err) return next(err);
      const role = req.auth?.user.consoleRole as ConsoleRole | null | undefined;
      if (!role || RANK[role] < RANK[min]) return next(new AppError(403, 'FORBIDDEN', 'You do not have permission for this action.'));
      next();
    });
  };
}
