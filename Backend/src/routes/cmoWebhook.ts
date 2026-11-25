import { Router } from 'express';
import { captureEvents } from '../services/cmo/leads';
import { equalSecret, parseEvents, validSignature } from '../services/cmo/webhook';

const router = Router();
router.get('/', (req, res) => {
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (req.query['hub.mode'] !== 'subscribe' || typeof token !== 'string' || typeof challenge !== 'string'
    || !equalSecret(token, process.env.META_WEBHOOK_VERIFY_TOKEN || '')) return res.sendStatus(403);
  return res.status(200).type('text/plain').send(challenge);
});
router.post('/', async (req, res) => {
  const raw = (req as typeof req & { rawBody?: Buffer }).rawBody;
  if (!validSignature(raw, req.get('x-hub-signature-256'))) return res.sendStatus(401);
  // Durable ingestion before acknowledgement; provider retries cannot duplicate the event.
  const saved = await captureEvents(parseEvents(req.body));
  return res.status(200).json({ received: true, saved });
});
export default router;
