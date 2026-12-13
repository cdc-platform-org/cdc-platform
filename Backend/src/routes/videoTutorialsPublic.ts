/**
 * Public read of finished tutorial videos, mounted at `/api/public/video-tutorials` (see server.ts). No login: tool and product
 * pages show these videos to everyone. Only what the player needs is returned (video URL, length, quiz checkpoints with their
 * timestamps); scripts, subtitles text and admin data stay private. Written by the admin page (routes/admin/adminVideoTutorials.ts).
 *   GET /:key?lang=ka   key is "tool:<slug>" or "product:<id>"; falls back to English, then Georgian, then any rendered language
 */
import { Router, Request, Response } from 'express';
import { rateLimit } from '../middleware/rateLimit';
import { readRecords, renderedLanguages } from '../services/videoTutorials/jobs';
import { isTutorialLanguage } from '../services/videoTutorials/plan';

const router = Router();
const KEY = /^(tool|product):[A-Za-z0-9_.-]{1,100}$/;

router.get('/:key', rateLimit({ windowMs: 60 * 1000, max: 120, message: 'Too many requests.' }), async (req: Request, res: Response) => {
  if (!KEY.test(req.params.key)) return res.status(404).json({ message: 'Not found.' });
  const record = (await readRecords())[req.params.key];
  const available = renderedLanguages(record);
  if (!record || !available.length) return res.status(404).json({ message: 'No tutorial video for this item.' });
  const wanted = isTutorialLanguage(req.query.lang) ? req.query.lang : 'en';
  const language = [wanted, 'en' as const, 'ka' as const].find((l) => available.includes(l)) ?? available[0];
  const result = record[language]!;
  res.set('Cache-Control', 'public, max-age=60');
  res.json({
    data: {
      language,
      availableLanguages: available,
      title: record.title,
      mp4Url: result.mp4Url,
      seconds: result.seconds,
      music: result.music ?? null,
      checkpoints: (result.plan?.checkpoints ?? []).filter((c) => typeof c.timestampSec === 'number'),
    },
  });
});

export default router;
