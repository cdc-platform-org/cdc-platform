/**
 * Public read of finished tutorial videos, mounted at `/api/public/video-tutorials` (see server.ts). No login: tool and product
 * pages show these videos to everyone. Only what the player needs is returned (video URL, length, music track). Tool/product
 * tutorials have no quiz checkpoints; saved ones from earlier versions are never sent; scripts, subtitles text and admin data stay private. Written by the admin page (routes/admin/adminVideoTutorials.ts).
 *   GET /:key?lang=ka   key is "tool:<slug>" or "product:<id>"; falls back to English, then Georgian, then any rendered language
 */
import { Router, Request, Response } from 'express';
import { rateLimit } from '../middleware/rateLimit';
import { readRecords, renderedLanguages } from '../services/videoTutorials/jobs';
import { getDefaultMusic, musicFor } from '../services/videoTutorials/defaultMusic';
import { isTutorialLanguage } from '../services/videoTutorials/plan';

const router = Router();
const KEY = /^(tool|product|custom):[A-Za-z0-9_.-]{1,100}$/;

// Every item that has a rendered video, for the public /tutorials page (title and cover in the visitor's language when there is one).
router.get('/', rateLimit({ windowMs: 60 * 1000, max: 60, message: 'Too many requests.' }), async (req: Request, res: Response) => {
  const wanted = isTutorialLanguage(req.query.lang) ? req.query.lang : 'en';
  const records = await readRecords();
  const data = Object.entries(records)
    .map(([key, record]) => {
      const available = renderedLanguages(record);
      const language = [wanted, 'en' as const, 'ka' as const].find((l) => available.includes(l)) ?? available[0];
      return language ? { key, title: record.title, coverUrl: record[language]?.coverUrl ?? null, seconds: record[language]?.seconds ?? 0, languages: available } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.title.localeCompare(b.title));
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ data });
});

router.get('/:key', rateLimit({ windowMs: 60 * 1000, max: 120, message: 'Too many requests.' }), async (req: Request, res: Response) => {
  if (!KEY.test(req.params.key)) return res.status(404).json({ message: 'Not found.' });
  const [records, siteMusic] = await Promise.all([readRecords(), getDefaultMusic()]);
  const record = records[req.params.key];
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
      // The tutorial's own music, else the site-wide track (services/videoTutorials/defaultMusic.ts), so screen recordings get it too.
      music: musicFor(result, siteMusic),
    },
  });
});

export default router;
