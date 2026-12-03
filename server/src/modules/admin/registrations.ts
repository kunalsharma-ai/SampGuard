import { Router, type Request } from 'express';
import { z } from 'zod';
import { AppError, handle, ok, parse } from '../../lib/http.js';
import { crudFor } from '../../lib/crud.js';
import { requireAdmin } from '../../middleware/require-token.js';
import { Registration, REGISTRATION_STATUSES, type RegistrationFields } from '../../models/registration.js';
import { approveSchema, rejectSchema } from '../registrations/schemas.js';
import { approveRegistration, rejectRegistration } from '../registrations/service.js';

const listSchema = z.object({ status: z.enum(REGISTRATION_STATUSES).optional() });

export function registrationsRouter(): Router {
  const router = Router();
  const actor = (req: Request) => String(req.auth!.user._id);

  router.get(
    '/',
    requireAdmin('read_only'),
    handle(async (req, res) => {
      const { status } = parse(listSchema, req.query);
      const items = await crudFor<RegistrationFields>(Registration, req, actor(req)).list(status ? { status } : {}, null, { createdAt: -1 });
      ok(res, items.map((r) => ({ ...r, id: String(r._id), _id: undefined })));
    }),
  );

  router.get(
    '/:id',
    requireAdmin('read_only'),
    handle(async (req, res) => {
      const reg = await crudFor<RegistrationFields>(Registration, req, actor(req)).read(String(req.params.id));
      if (!reg) throw new AppError(404, 'NOT_FOUND', 'Registration not found.');
      ok(res, reg);
    }),
  );

  router.post(
    '/:id/approve',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const input = parse(approveSchema, req.body);
      ok(res, await approveRegistration(String(req.params.id), input, req, actor(req)));
    }),
  );

  router.post(
    '/:id/reject',
    requireAdmin('support_admin'),
    handle(async (req, res) => {
      const input = parse(rejectSchema, req.body);
      await rejectRegistration(String(req.params.id), input, req, actor(req));
      ok(res, { status: input.status });
    }),
  );

  return router;
}
