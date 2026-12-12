/**
 * Express router mounted at `/api/admin/video-tutorials` (see server.ts). SUPER_ADMIN / MANAGER only.
 * Endpoints:
 *   GET  /items?q=             AI tools + store products to choose from, with "already has videos" flags
 *   GET  /items/:key           facts of one item + its saved videos (key is "tool:<slug>" or "product:<id>")
 *   POST /draft                { itemKey } -> editable KA + EN scripts (AI, or a template when AI is unavailable)
 *   POST /render               multipart: itemKey, scriptKa, scriptEn, languages, musicVolume (0-100), music? (MP3/WAV/M4A/OGG, 20 MB)
 *                              -> 202 { job }; one MP4 + SRT per language
 *   GET  /jobs/:id             progress of a render (polled)
 * Logic: services/videoTutorials/ (items, script, render, jobs).
 */
import { Router, Request, Response } from 'express';
import multer from 'multer';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { z } from 'zod';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { rateLimit } from '../../middleware/rateLimit';
import { sniffAudioKind } from '../../services/storage/mediaSniff';
import { logAdminAction } from '../../services/account/auditLogService';
import { getTutorialItem, listTutorialItems } from '../../services/videoTutorials/items';
import { MAX_SCRIPT_CHARS, draftScripts, splitCaptions } from '../../services/videoTutorials/script';
import { MAX_CAPTIONS } from '../../services/videoTutorials/render';
import { enqueueJob, getJob, isItemBusy, readRecords } from '../../services/videoTutorials/jobs';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

const MUSIC_MAX_MB = 20;
const musicUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MUSIC_MAX_MB * 1024 * 1024, files: 1, fields: 12 } });

router.get('/items', async (req: Request, res: Response) => {
  const [items, records] = await Promise.all([listTutorialItems(String(req.query.q ?? '')), readRecords()]);
  res.json({ data: items.map((i) => ({ ...i, hasKa: !!records[i.key]?.ka, hasEn: !!records[i.key]?.en })) });
});

router.get('/items/:key', async (req: Request, res: Response) => {
  const item = await getTutorialItem(req.params.key);
  if (!item) return res.status(404).json({ message: 'Item not found.' });
  res.json({ data: { item, record: (await readRecords())[item.key] ?? null, busy: isItemBusy(item.key) } });
});

router.post('/draft', rateLimit({ windowMs: 60 * 60 * 1000, max: 40, message: 'Too many drafts. Please try again later.' }), async (req: Request, res: Response) => {
  const parsed = z.object({ itemKey: z.string().min(3).max(120) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'itemKey is required.' });
  const item = await getTutorialItem(parsed.data.itemKey);
  if (!item) return res.status(404).json({ message: 'Item not found.' });
  res.json({ data: await draftScripts(item) });
});

const renderBody = z.object({
  itemKey: z.string().min(3).max(120),
  scriptKa: z.string().max(MAX_SCRIPT_CHARS).default(''),
  scriptEn: z.string().max(MAX_SCRIPT_CHARS).default(''),
  languages: z.string().default('ka,en'),
  musicVolume: z.coerce.number().min(0).max(100).default(15),
});

const receiveMusic = (req: Request, res: Response, next: () => void) =>
  musicUpload.single('music')(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: `The music file exceeds ${MUSIC_MAX_MB} MB.` });
    return res.status(400).json({ message: 'The upload could not be read.' });
  });

router.post('/render', rateLimit({ windowMs: 60 * 60 * 1000, max: 20, message: 'Too many renders. Please try again later.' }), receiveMusic, async (req: Request, res: Response) => {
  const parsed = renderBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ message: 'Invalid request.' });
  const { itemKey, scriptKa, scriptEn, musicVolume } = parsed.data;
  const languages = [...new Set(parsed.data.languages.split(',').map((l) => l.trim()))].filter((l): l is 'ka' | 'en' => l === 'ka' || l === 'en');
  if (!languages.length) return res.status(400).json({ message: 'Choose at least one language.' });

  const item = await getTutorialItem(itemKey);
  if (!item) return res.status(404).json({ message: 'Item not found.' });
  if (isItemBusy(itemKey)) return res.status(409).json({ message: 'A video for this item is already being made.' });

  const scripts = { ka: scriptKa.trim(), en: scriptEn.trim() };
  for (const language of languages) {
    const lines = splitCaptions(scripts[language]).length;
    if (!lines) return res.status(400).json({ message: `The ${language.toUpperCase()} script is empty.` });
    if (lines > MAX_CAPTIONS) return res.status(400).json({ message: `The ${language.toUpperCase()} script is too long (${lines} caption lines, max ${MAX_CAPTIONS}).` });
  }

  let music: { file: string; volume: number; name: string } | null = null;
  if (req.file) {
    // The format is judged from the bytes, not from the client-sent name or Content-Type.
    const kind = sniffAudioKind(req.file.buffer);
    if (!kind) return res.status(400).json({ message: 'Background music must be an MP3, WAV, M4A or OGG file.' });
    const file = path.join(os.tmpdir(), `cdc-tutorial-music-${crypto.randomUUID()}.${kind}`);
    await fs.promises.writeFile(file, req.file.buffer);
    music = { file, volume: musicVolume / 100, name: path.basename(req.file.originalname || `music.${kind}`).slice(0, 120) };
  }

  const job = enqueueJob({ itemKey, title: item.title.en || item.title.ka, scripts, languages, music });
  await logAdminAction({ action: 'videoTutorial.render', targetType: 'VideoTutorial', targetId: itemKey, performedById: req.user!.id });
  res.status(202).json({ data: { job } });
});

router.get('/jobs/:id', (req: Request, res: Response) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ message: 'Job not found (the server may have restarted).' });
  res.json({ data: { job } });
});

export default router;
