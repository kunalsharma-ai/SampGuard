import express, { Router, type Request, type Response } from 'express';
import { handle } from '../../lib/http.js';
import { audit } from '../../lib/audit.js';
import { finishFederation, providersForClient } from './service.js';
import { providerList } from './broker.js';
import { Application } from '../../models/application.js';

const pick = (v: unknown) => (typeof v === 'string' ? v.slice(0, 4096) : undefined);

/**
 * Provider → SampGuard callback (one static URL per provider, registered in the
 * provider's developer console). Apple posts the response (form_post), the
 * others redirect with a GET.
 */
export function federationRouter(): Router {
  const router = Router();
  const run = async (req: Request, res: Response) => {
    const key = String(req.params.key).toLowerCase();
    const src = (req.method === 'POST' ? req.body : req.query) as Record<string, unknown>;
    const out = await finishFederation(key, {
      code: pick(src.code),
      state: pick(src.state),
      error: pick(src.error),
      error_description: pick(src.error_description),
      user: pick(src.user),
    });
    if (out.ticket && out.uid) {
      return res.redirect(303, `/api/v1/interaction/${encodeURIComponent(out.uid)}/federated/complete?t=${encodeURIComponent(out.ticket)}`);
    }
    const err = out.error!;
    await audit({ action: 'login.failure', result: 'failure', req, meta: { method: key, code: err.code } });
    const qs = new URLSearchParams({ error: err.code, message: err.message });
    if (out.uid) qs.set('uid', out.uid);
    return res.redirect(303, `/signin?${qs.toString()}`);
  };
  router.get('/callback/:key', handle(run));

  /**
   * Public list of enabled sign-in providers, for apps that draw their own
   * buttons (SampConnect). Display data only. With ?client_id= the list is the
   * one that app offers. Response shape is fixed by the consumer:
   * { providers: [{ id, name, enabled, display_order, icon? }] } — not wrapped in { data }.
   */
  router.get(
    '/providers',
    handle(async (req, res) => {
      const clientId = typeof req.query.client_id === 'string' ? req.query.client_id.slice(0, 100) : undefined;
      if (clientId && !(await Application.exists({ clientId, isDeleted: false }))) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Unknown client_id.' } });
        return;
      }
      res.set('Cache-Control', 'public, max-age=30');
      res.json(providerList(await providersForClient(clientId)));
    }),
  );
  router.post('/callback/:key', express.urlencoded({ extended: false, limit: '16kb' }), handle(run));
  return router;
}
