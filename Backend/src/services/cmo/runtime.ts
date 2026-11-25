/** The only server hook. All jobs fail independently; disabled by default. */
import type { Express } from 'express';
import { Router } from 'express';
import adminCmo from '../../routes/admin/adminCmo';
import cmoWebhook from '../../routes/cmoWebhook';
import { cmoEnabled, discoverApprovedProducts, runCampaignQueue } from './campaigns';
import { runLeadQueue } from './leads';
import { collectLiveStoryMetrics, runPerformanceCollection } from './analytics';
import { equalSecret } from './webhook';
import { quarantineInterrupted } from './queue';

export function registerCmo(app: Express): void {
  app.use('/api/integrations/meta/webhook', cmoWebhook);
  app.use('/api/admin/cmo', adminCmo);
  const cron = Router();
  cron.use((req, res, next) => equalSecret(req.get('x-cron-secret') || '', process.env.CRON_SECRET || '') ? next() : res.sendStatus(401));
  cron.post('/publish', async (_req, res) => { await quarantineInterrupted(); res.json(await runCampaignQueue()); });
  cron.post('/discover', async (_req, res) => res.json({ planned: await discoverApprovedProducts() }));
  cron.post('/leads', async (_req, res) => res.json({ processed: await runLeadQueue() }));
  cron.post('/analytics', async (_req, res) => res.json({ status: await runPerformanceCollection() }));
  cron.post('/story-insights', async (_req, res) => res.json({ status: await collectLiveStoryMetrics() }));
  app.use('/api/cron/cmo', cron);

  if (!cmoEnabled() || process.env.CMO_SCHEDULER_ENABLED === 'false') return;
  const schedule = (label: string, ms: number, job: () => Promise<unknown>) => {
    let busy = false;
    const tick = async () => {
      if (busy || !cmoEnabled()) return;
      busy = true;
      try { await job(); } catch { console.error(`[cmo] ${label} failed; existing services continue`); }
      finally { busy = false; }
    };
    setTimeout(() => void tick(), 30_000).unref();
    setInterval(() => void tick(), ms).unref();
  };
  schedule('delivery', 5 * 60_000, async () => { await quarantineInterrupted(); return runCampaignQueue(); });
  schedule('leads', 60_000, runLeadQueue);
  schedule('discovery', 30 * 60_000, discoverApprovedProducts);
  schedule('analytics', 60 * 60_000, runPerformanceCollection);
  schedule('story-insights', 60 * 60_000, collectLiveStoryMetrics);
}
