/**
 * Express router mounted at `/api/admin/video-tutorials` (see server.ts). SUPER_ADMIN / MANAGER only.
 * Endpoints:
 *   GET  /languages            the site languages a tutorial can be made in (all nine locales)
 *   GET  /voice-status         Azure Neural availability + the voice per language (the admin page warns when it is not Azure)
 *   GET  /items?q=             AI tools + store products to choose from, with the languages that already have a video
 *   GET  /items/:key           facts of one item + its saved videos (key is "tool:<slug>", "product:<id>" or "custom:<id>")
 *   POST /custom, PUT /custom/:id, DELETE /custom/:id   custom walkthroughs (general platform guides): { titleKa, titleEn, descriptionKa, descriptionEn }
 *   POST /draft                { itemKey, language, basePlan? } -> an editable plan (slides + voice-over; no quiz) in that language:
 *                              generated from the item, or translated from basePlan (AI, or a template when AI is unavailable)
 *   POST /render               multipart: itemKey, plans (JSON: { <lang>: plan }), musicVolume (0-100), music? (MP3/WAV/M4A/OGG, 20 MB)
 *                              -> 202 { job }; one 1080p MP4 + SRT per language
 *   POST /items/:key/recording  multipart: language, video (MP4 screen recording from scripts/tutorial-agent), srt?, cover? -> publishes it as that language's video
 *   GET  /jobs/:id             progress of a render (polled)
 *   GET  /default-music        the site-wide background music (or null)
 *   PUT  /default-music        multipart: music? (MP3/WAV/M4A/OGG, 20 MB), volume (0-100), enabled ('true'|'false'): played under every
 *                              tutorial without its own music (services/videoTutorials/defaultMusic.ts)
 * Logic: services/videoTutorials/ (items, plan, draft, render, jobs). The public player reads routes/videoTutorialsPublic.ts.
 */
import { Router, Request, Response } from 'express';
import multer from 'multer';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { z } from 'zod';
import type { TutorialLanguage, TutorialPlan } from '../../services/videoTutorials/plan';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { rateLimit } from '../../middleware/rateLimit';
import { sniffAudioKind } from '../../services/storage/mediaSniff';
import { uploadImage } from '../../services/integrations/imageStorage';
import { logAdminAction } from '../../services/account/auditLogService';
import { getTutorialItem, listTutorialItems } from '../../services/videoTutorials/items';
import { LANGUAGE_NAMES, TUTORIAL_LANGUAGES, isTutorialLanguage, planSchema } from '../../services/videoTutorials/plan';
import { generatePlan, templatePlan, translatePlan } from '../../services/videoTutorials/draft';
import { MAX_CAPTIONS, slideCaptions } from '../../services/videoTutorials/render';
import { CUSTOM_ID, customKey, deleteCustomItem, saveCustomItem } from '../../services/videoTutorials/customItems';
import { defaultEngineFor, isEdgeFallbackAllowed } from '../../services/learning/lessonNarration';
import { isTtsConfigured } from '../../services/ai/azureSpeechService';
import { AZURE_TTS_OUTPUT_FORMAT } from '../../services/ai/speechSsml';
import { NARRATION_VOICES } from '../../services/ai/speechVoices';
import { sniffImageMime, sniffVideoMime } from '../../services/storage/mediaSniff';
import { probeDurationSeconds } from '../../services/learning/lessonVideoRender';
import { enqueueJob, getJob, isItemBusy, readRecords, renderedLanguages, saveLanguageResult } from '../../services/videoTutorials/jobs';
import { DEFAULT_MUSIC_VOLUME, getDefaultMusic, readDefaultMusicSetting, saveDefaultMusic } from '../../services/videoTutorials/defaultMusic';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

const MUSIC_MAX_MB = 20;
const musicUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MUSIC_MAX_MB * 1024 * 1024, files: 1, fields: 12 } });

router.get('/languages', (_req: Request, res: Response) => {
  res.json({ data: TUTORIAL_LANGUAGES.map((code) => ({ code, ...LANGUAGE_NAMES[code] })) });
});

// Which voice speaks each language, and whether the flagship Azure Neural voices (48 kHz) are available at all. Without an Azure Speech key every
// render uses the free Edge voices (24 kHz, lower quality): the admin page shows this as a warning before anyone renders.
router.get('/voice-status', (_req: Request, res: Response) => {
  const azure = isTtsConfigured();
  res.json({
    data: {
      azureConfigured: azure,
      // 'azure' = flagship Azure Neural voices; 'edge' = the free fallback is allowed and will be used; 'blocked' = no Azure and the fallback is not allowed (renders fail).
      engine: azure ? 'azure' : isEdgeFallbackAllowed() ? 'edge' : 'blocked',
      format: azure ? AZURE_TTS_OUTPUT_FORMAT : 'edge 24 kHz',
      // Which engine speaks each language by default: Georgian = Gemini TTS (when its key is set), the rest = Azure Neural.
      engines: Object.fromEntries(TUTORIAL_LANGUAGES.map((code) => [code, defaultEngineFor(code)])),
      voices: TUTORIAL_LANGUAGES.map((code) => ({ code, voice: NARRATION_VOICES[code].voice, fallbackVoice: NARRATION_VOICES[code].fallbackVoice ?? null })),
    },
  });
});

router.get('/items', async (req: Request, res: Response) => {
  const [items, records] = await Promise.all([listTutorialItems(String(req.query.q ?? '')), readRecords()]);
  res.json({ data: items.map((i) => ({ ...i, languages: renderedLanguages(records[i.key]) })) });
});

router.get('/items/:key', async (req: Request, res: Response) => {
  const item = await getTutorialItem(req.params.key);
  if (!item) return res.status(404).json({ message: 'Item not found.' });
  res.json({ data: { item, record: (await readRecords())[item.key] ?? null, busy: isItemBusy(item.key) } });
});

const line = (max: number) => z.string().trim().max(max);
const customBody = z.object({ titleKa: line(160).min(1), titleEn: line(160).default(''), descriptionKa: line(1200).default(''), descriptionEn: line(1200).default('') })
  .refine((b) => b.titleKa || b.titleEn, { message: 'A title is required.' });
const toInput = (b: z.infer<typeof customBody>) => ({ title: { ka: b.titleKa, en: b.titleEn || b.titleKa }, description: { ka: b.descriptionKa || b.descriptionEn, en: b.descriptionEn || b.descriptionKa } });

router.post('/custom', async (req: Request, res: Response) => {
  const parsed = customBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ message: 'A Georgian title is required.' });
  const item = await saveCustomItem(toInput(parsed.data));
  res.status(201).json({ data: { key: customKey(item!.id), kind: 'custom', title: item!.title.en, subtitle: item!.title.ka, languages: [] } });
});

router.put('/custom/:id', async (req: Request, res: Response) => {
  const parsed = customBody.safeParse(req.body ?? {});
  if (!parsed.success || !CUSTOM_ID.test(req.params.id)) return res.status(400).json({ message: 'A Georgian title is required.' });
  const item = await saveCustomItem(toInput(parsed.data), req.params.id);
  if (!item) return res.status(404).json({ message: 'Walkthrough not found.' });
  res.json({ data: { key: customKey(item.id), kind: 'custom', title: item.title.en, subtitle: item.title.ka } });
});

// Removes the guide's definition only; videos already rendered stay in the records and on /tutorials until replaced.
router.delete('/custom/:id', async (req: Request, res: Response) => {
  if (!CUSTOM_ID.test(req.params.id) || !(await deleteCustomItem(req.params.id))) return res.status(404).json({ message: 'Walkthrough not found.' });
  res.status(204).end();
});

const draftBody = z.object({ itemKey: z.string().min(3).max(120), language: z.string(), basePlan: planSchema.optional() });

router.post('/draft', rateLimit({ windowMs: 60 * 60 * 1000, max: 120, message: 'Too many drafts. Please try again later.' }), async (req: Request, res: Response) => {
  const parsed = draftBody.safeParse(req.body);
  if (!parsed.success || !isTutorialLanguage(parsed.data.language)) return res.status(400).json({ message: 'itemKey, language and (optionally) a valid basePlan are required.' });
  const item = await getTutorialItem(parsed.data.itemKey);
  if (!item) return res.status(404).json({ message: 'Item not found.' });
  const { language, basePlan } = parsed.data;
  if (!basePlan) return res.json({ data: await generatePlan(item, language) });
  const translated = await translatePlan(basePlan, language);
  // Without a real translation the item's own facts make a better starting point than a copy of the base plan (Georgian especially).
  res.json({ data: translated.source === 'ai' ? translated : { plan: templatePlan(item, language), source: 'template' } });
});

const renderBody = z.object({
  itemKey: z.string().min(3).max(120),
  plans: z.string().max(600_000),
  musicVolume: z.coerce.number().min(0).max(100).default(15),
});

const MUSIC_FORMAT_ERROR = 'Background music must be an MP3, WAV, M4A or OGG file.';

/**
 * Stores an uploaded music file as its own file (the video carries the voice only and the player plays the music, so it can be
 * muted on its own). The format is judged from the bytes, not from the client-sent name or Content-Type; null = not audio.
 */
async function storeMusicFile(file: Express.Multer.File): Promise<{ url: string; name: string } | null> {
  const kind = sniffAudioKind(file.buffer);
  if (!kind) return null;
  const url = await uploadImage({
    buffer: file.buffer,
    mimetype: { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg' }[kind],
    folderName: 'video-tutorials',
    filename: `music-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${kind}`,
  });
  return { url, name: path.basename(file.originalname || `music.${kind}`).slice(0, 120) };
}

const receiveMusic = (req: Request, res: Response, next: () => void) =>
  musicUpload.single('music')(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: `The music file exceeds ${MUSIC_MAX_MB} MB.` });
    return res.status(400).json({ message: 'The upload could not be read.' });
  });

router.post('/render', rateLimit({ windowMs: 60 * 60 * 1000, max: 20, message: 'Too many renders. Please try again later.' }), receiveMusic, async (req: Request, res: Response) => {
  const parsed = renderBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ message: 'Invalid request.' });
  const { itemKey, musicVolume } = parsed.data;
  let rawPlans: unknown;
  try { rawPlans = JSON.parse(parsed.data.plans); } catch { return res.status(400).json({ message: 'plans must be JSON.' }); }
  const entries = Object.entries(rawPlans && typeof rawPlans === 'object' ? (rawPlans as Record<string, unknown>) : {}).filter(([l]) => isTutorialLanguage(l));
  if (!entries.length) return res.status(400).json({ message: 'Choose at least one language.' });
  const plans: Partial<Record<TutorialLanguage, TutorialPlan>> = {};
  for (const [language, raw] of entries) {
    const plan = planSchema.safeParse(raw);
    if (!plan.success) return res.status(400).json({ message: `The ${language.toUpperCase()} plan is invalid: ${plan.error.issues[0]?.path.join('.')} ${plan.error.issues[0]?.message}` });
    // Tool/product tutorials carry no quiz: whatever a client sends in `checkpoints` is dropped.
    plans[language as TutorialLanguage] = { ...plan.data, checkpoints: [] };
  }
  const languages = Object.keys(plans) as TutorialLanguage[];

  const item = await getTutorialItem(itemKey);
  if (!item) return res.status(404).json({ message: 'Item not found.' });
  if (isItemBusy(itemKey)) return res.status(409).json({ message: 'A video for this item is already being made.' });

  for (const language of languages) {
    const per = slideCaptions(plans[language]!);
    const empty = per.findIndex((c) => !c.length);
    if (empty >= 0) return res.status(400).json({ message: `${language.toUpperCase()}: slide ${empty + 1} has no narration.` });
    const lines = per.reduce((n, c) => n + c.length, 0);
    if (lines > MAX_CAPTIONS) return res.status(400).json({ message: `The ${language.toUpperCase()} script is too long (${lines} caption lines, max ${MAX_CAPTIONS}).` });
  }

  let music: { url: string; volume: number; name: string } | null = null;
  if (req.file) {
    const stored = await storeMusicFile(req.file);
    if (!stored) return res.status(400).json({ message: MUSIC_FORMAT_ERROR });
    music = { ...stored, volume: musicVolume / 100 };
  }

  const job = enqueueJob({ itemKey, title: item.title.en || item.title.ka, plans, languages, music });
  await logAdminAction({ action: 'videoTutorial.render', targetType: 'VideoTutorial', targetId: itemKey, performedById: req.user!.id });
  res.status(202).json({ data: { job } });
});

// A real screen recording made with scripts/tutorial-agent (live app, cursor, clicks, Azure Neural voice, burned-in subtitles) is published as the
// item's video in one language: MP4 (+ .srt text and a cover image). Judged from the bytes, never from the names the client sends.
const RECORDING_MAX_MB = 100;
const recordingUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: RECORDING_MAX_MB * 1024 * 1024, files: 3, fields: 4 } })
  .fields([{ name: 'video', maxCount: 1 }, { name: 'srt', maxCount: 1 }, { name: 'cover', maxCount: 1 }]);

router.post('/items/:key/recording', rateLimit({ windowMs: 60 * 60 * 1000, max: 40, message: 'Too many uploads. Please try again later.' }),
  (req: Request, res: Response, next: () => void) => recordingUpload(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: `A file exceeds ${RECORDING_MAX_MB} MB.` });
    return res.status(400).json({ message: 'The upload could not be read.' });
  }),
  async (req: Request, res: Response) => {
    const language = req.body?.language;
    if (!isTutorialLanguage(language)) return res.status(400).json({ message: 'Choose the video language.' });
    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const video = files?.video?.[0];
    if (!video || sniffVideoMime(video.buffer) !== 'video/mp4') return res.status(400).json({ message: 'The video must be an MP4 file.' });
    const item = await getTutorialItem(req.params.key);
    if (!item) return res.status(404).json({ message: 'Item not found.' });
    if (isItemBusy(item.key)) return res.status(409).json({ message: 'A video for this item is already being made.' });

    const srtFile = files?.srt?.[0];
    const srt = srtFile ? srtFile.buffer.toString('utf8') : '';
    if (srtFile && (srt.length > 200_000 || !srt.includes('-->'))) return res.status(400).json({ message: 'The subtitle file is not a valid .srt.' });
    const coverFile = files?.cover?.[0];
    const coverMime = coverFile ? sniffImageMime(coverFile.buffer) : null;
    if (coverFile && (!coverMime || coverFile.size > 5 * 1024 * 1024)) return res.status(400).json({ message: 'The cover must be a PNG, JPEG or WebP image up to 5 MB.' });

    const tmp = path.join(os.tmpdir(), `cdc-recording-${crypto.randomUUID()}.mp4`);
    let seconds = 0;
    try {
      await fs.promises.writeFile(tmp, video.buffer);
      seconds = Math.round(await probeDurationSeconds(tmp));
    } catch {
      return res.status(400).json({ message: 'The MP4 could not be read.' });
    } finally {
      await fs.promises.rm(tmp, { force: true });
    }
    if (seconds < 3 || seconds > 600) return res.status(400).json({ message: 'The video must be between 3 seconds and 10 minutes long.' });

    const stamp = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const mp4Url = await uploadImage({ buffer: video.buffer, mimetype: 'video/mp4', folderName: 'video-tutorials', filename: `tutorial-${language}-${stamp}.mp4` });
    const coverUrl = coverFile && coverMime
      ? await uploadImage({ buffer: coverFile.buffer, mimetype: coverMime, folderName: 'video-tutorials', filename: `cover-${language}-${stamp}.${coverMime.split('/')[1]}` })
      : undefined;
    await saveLanguageResult(item.key, item.title.en || item.title.ka, language, { mp4Url, coverUrl, srt, seconds, renderedAt: new Date().toISOString(), source: 'screen-recording' });
    await logAdminAction({ action: 'videoTutorial.recording', targetType: 'VideoTutorial', targetId: item.key, performedById: req.user!.id });
    res.status(201).json({ data: { record: (await readRecords())[item.key] ?? null } });
  });

router.get('/default-music', async (_req: Request, res: Response) => {
  res.json({ data: { music: await getDefaultMusic() } });
});

const defaultMusicBody = z.object({
  volume: z.coerce.number().min(0).max(100).default(DEFAULT_MUSIC_VOLUME * 100),
  enabled: z.enum(['true', 'false']).default('true'),
});

// One track for every tutorial without its own music. A new file replaces the old one; without a file only volume / on-off change.
router.put('/default-music', rateLimit({ windowMs: 60 * 60 * 1000, max: 30, message: 'Too many changes. Please try again later.' }), receiveMusic, async (req: Request, res: Response) => {
  const parsed = defaultMusicBody.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ message: 'Invalid request.' });
  const current = await getDefaultMusic();
  const stored = req.file ? await storeMusicFile(req.file) : current && { url: current.url, name: current.name };
  if (req.file && !stored) return res.status(400).json({ message: MUSIC_FORMAT_ERROR });
  if (!stored) return res.status(400).json({ message: 'Upload a music file first.' });
  // Checked with the same rule the public read applies (https only): a URL the player would never get must not be reported as saved.
  const music = readDefaultMusicSetting({ defaultMusic: { ...stored, volume: parsed.data.volume / 100, enabled: parsed.data.enabled === 'true' } });
  if (!music) return res.status(502).json({ message: 'File storage returned an address the player cannot use (https is required). Check the storage settings.' });
  await saveDefaultMusic(music);
  await logAdminAction({ action: 'videoTutorial.defaultMusic', targetType: 'VideoTutorial', targetId: 'default-music', performedById: req.user!.id });
  res.json({ data: { music } });
});

router.get('/jobs/:id', (req: Request, res: Response) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ message: 'Job not found (the server may have restarted).' });
  res.json({ data: { job } });
});

export default router;
