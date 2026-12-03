/**
 * Express router mounted at `/api/admin/copilot` (see server.ts) - the admin assistant "Iako".
 * SUPER_ADMIN only: it can read sales/money data and prepare price changes.
 * Endpoints:
 *   POST /chat                   { messages: [{ role, content }] } -> { reply, pending[], toolsUsed[] }
 *   GET  /actions                pending (unconfirmed, unexpired) actions of this admin
 *   POST /actions/:id/confirm    applies the stored action, writes the audit log
 *   POST /actions/:id/cancel
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate, requireNotBannedOrDeleted, requireAdminRole } from '../../middleware/auth';
import { rateLimit } from '../../middleware/rateLimit';
import { CopilotError, cancelAction, confirmAction, listPendingActions, runCopilotTurn } from '../../services/adminCopilot';

const router = Router();
router.use(authenticate, requireNotBannedOrDeleted, requireAdminRole('SUPER_ADMIN'));

const chatLimit = rateLimit({ windowMs: 60_000, max: 12, keyGenerator: (req: Request) => `copilot:${req.user!.id}`, message: 'Too many messages. Please wait a moment.' });

const chatSchema = z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) })).min(1).max(40),
});

function fail(err: unknown, res: Response) {
  if (err instanceof CopilotError) return res.status(err.status).json({ message: err.message });
  if (err instanceof z.ZodError) return res.status(400).json({ message: 'Invalid input.' });
  console.error('[admin/copilot]', err);
  return res.status(500).json({ message: 'Iako is temporarily unavailable. Please try again.' });
}

router.post('/chat', chatLimit, async (req: Request, res: Response) => {
  try {
    const { messages } = chatSchema.parse(req.body);
    if (messages[messages.length - 1].role !== 'user') return res.status(400).json({ message: 'The last message must be from the admin.' });
    res.json({ data: await runCopilotTurn(req.user!.id, messages) });
  } catch (err) {
    fail(err, res);
  }
});

router.get('/actions', async (req: Request, res: Response) => {
  try {
    res.json({ data: await listPendingActions(req.user!.id) });
  } catch (err) {
    fail(err, res);
  }
});

router.post('/actions/:id/confirm', async (req: Request, res: Response) => {
  try {
    res.json({ data: await confirmAction(req.user!.id, req.params.id) });
  } catch (err) {
    fail(err, res);
  }
});

router.post('/actions/:id/cancel', async (req: Request, res: Response) => {
  try {
    res.json({ data: await cancelAction(req.user!.id, req.params.id) });
  } catch (err) {
    fail(err, res);
  }
});

export default router;
