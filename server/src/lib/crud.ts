import type { Request } from 'express';
import type { Model } from 'mongoose';
import { CrudController } from 'express-web-tools';

/**
 * Thin wrapper around express-web-tools' CrudController.
 *
 * IMPORTANT: CrudController stores the current request (user, origin, IP) on
 * the instance. A shared instance would mix data between concurrent requests,
 * so we create a NEW controller per request. Keep all usage behind this helper
 * so upgrades of the pinned library only touch this file.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mongoose model generics are not assignable across this helper boundary; callers pass the row type T explicitly.
export function crudFor<T>(model: Model<any>, req: Request, actorId: string): CrudController<T> {
  const controller = new CrudController<T>(model as Model<T>);
  controller.request = Object.assign(Object.create(req) as Request, {
    user: { _id: actorId },
    clientIP: req.ip ?? 'unknown',
  });
  return controller;
}
