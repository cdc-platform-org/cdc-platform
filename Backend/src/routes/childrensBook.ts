/**
 * Express router mounted at `/api/childrens-books` (see server.ts).
 * Endpoints:
 *   POST /
 *   GET /style-samples/:style
 *   GET /shared/:token
 *   GET /shared/:token/cover
 *   GET /shared/:token/portrait
 *   GET /shared/:token/page/:pageNumber/image
 *   GET /shared/:token/audio/page/:pageNumber
 *   GET /shared/:token/audio/full-story.mp3
 *   GET /
 *   GET /:id
 *   PUT /:id/character-config
 *   PUT /:id/font
 *   POST /:id/character-photo
 *   GET /:id/character-photo
 *   DELETE /:id/character-photo
 *   PATCH /:id/audio-upgrade
 *   POST /:id/story-plan
 *   POST /:id/story-text/rewrite
 *   PUT /:id/story-text
 *   POST /:id/story-text/approve
 *   POST /:id/story-text/regenerate
 *   POST /:id/character-preview
 *   GET /:id/character-preview/image
 *   GET /:id/page/:pageNumber/image
 *   POST /:id/character-approval
 *   POST /:id/preview-confirm
 *   POST /:id/payment/dev-simulate
 *   POST /:id/final-generation/start
 *   GET /:id/final-generation/status
 *   POST /:id/revision
 *   … and 11 more
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import { authenticate, requireApproved } from '../middleware/auth';
import {
  isSupportedLanguage,
  isValidPageNumber,
  isAllowedPageCount,
  calculateBookPrice,
  canApproveCharacter,
  canStartFinalGeneration,
  canClaimRevision,
  buildLogicalOperationKey,
} from '../services/childrensBook/bookStateService';
import { generateStoryPlan, planPagesFromFreshStory, CharacterConfig, StoryPlan } from '../services/childrensBook/bookStoryPlanService';
import {
  writeStoryTexts,
  writeFreshStory,
  pickStoryIdea,
  isPlaceholderStoryText,
  StoryTextGenerationError,
  validateStoryTextEdits,
  StoryTextEdit,
  MAX_STORY_TEXT_REGENERATIONS,
} from '../services/childrensBook/bookStoryTextService';
import { generateBookImage, isImageGenerationMocked } from '../services/childrensBook/bookImageGenerationService';
import { reviewBookScene } from '../services/childrensBook/bookSceneQaService';
import { buildBookPdf, parsePrintSettings, printFileSuffix } from '../services/childrensBook/bookPdfService';
import { storeBookAsset, readBookAsset, deleteBookAsset } from '../services/childrensBook/bookStorageService';
import { optimizeBookIllustration } from '../services/childrensBook/bookImageOptimizer';
import {
  validateCharacterExtras,
  appearancePromptLine,
  photoReferencePromptLine,
  normalizeCharacterPhoto,
  loadReferenceImage,
  loadCharacterReference,
  validateSiblings,
  siblingsPromptLine,
  groupPortraitPromptLine,
  SiblingConfig,
  consistencyPromptLine,
  pageStoryPromptLines,
  ALLOWED_CHARACTER_PHOTO_TYPES,
  MAX_CHARACTER_PHOTO_BYTES,
} from '../services/childrensBook/bookCharacterDetailsService';
import { isBookDevPaymentSimulationEnabled, isBookAiMocked } from '../services/childrensBook/bookMockConfig';
import { completeChildrensBookPurchase } from '../services/childrensBook/bookPurchaseFulfillment';
import { startFinalGeneration } from '../services/childrensBook/bookFinalGenerationService';
import { buildAndStoreBookPdf, collectPdfPages } from '../services/childrensBook/bookFinishingService';
import { createBookUrl, findBookByShareToken, newShareToken, pdfExtrasForBook, readExtras, saveExtras } from '../services/childrensBook/bookExtrasService';
import { attachmentHeader, buildFullStoryMp3, latestNarrations } from '../services/childrensBook/bookAudioBundle';
import { readCast, castPromptLine } from '../services/childrensBook/bookCastService';
import { pageCharactersPromptLines } from '../services/childrensBook/bookPageCharacters';
import { getStyleSample } from '../services/childrensBook/bookStyleSamples';
import { calculateAudioPrice, calculateTotalBookPrice, canGenerateNarration, narrationLanguageForBook } from '../services/childrensBook/bookNarrationService';
import { getBookNarrationProvider } from '../services/childrensBook/bookNarrationProviders';
import { AzureSpeechError } from '../services/ai/azureSpeechService';
import { GeminiTtsError } from '../services/ai/geminiTtsService';
import { isIllustrationStyle, illustrationStylePromptLine } from '../services/childrensBook/bookIllustrationStyles';
import { isBookFontId, DEFAULT_BOOK_FONT } from '../services/childrensBook/bookFonts';
import { claimNarrationRefresh, staleNarrationPages } from '../services/childrensBook/bookFinishedEditService';

const router = Router();

// Illustration styles the wizard offers live in bookIllustrationStyles.ts;
// anything else is refused server-side, not just hidden in the UI.

function isOwner(book: { userId: string } | null, userId: string): book is { userId: string } {
  return !!book && book.userId === userId;
}

// Builds characterConfig from a client payload using only the fields the
// client is allowed to set. Server-owned keys (photoKey, previewImageKey,
// ...) are never read from the request: they point at private storage, so
// a client-supplied value could otherwise make the image routes read an
// asset that belongs to someone else's book.
type CharacterInput = { name: string; age?: number; traits?: string[]; favoriteThing?: string; dedication?: string | null; appearance?: string; extraCharacters?: string; siblings?: SiblingConfig[] };
function sanitizeCharacterInput(raw: any): { ok: true; value: CharacterInput } | { ok: false; message: string } {
  const extras = validateCharacterExtras({ appearance: raw?.appearance, extraCharacters: raw?.extraCharacters });
  if (!extras.ok) return extras;
  const siblings = validateSiblings(raw?.siblings);
  if (!siblings.ok) return siblings;
  const value: CharacterInput = { name: String(raw.name).trim() };
  if (typeof raw.age === 'number' && Number.isFinite(raw.age)) value.age = raw.age;
  if (Array.isArray(raw.traits)) value.traits = raw.traits.filter((t: unknown) => typeof t === 'string' && t.trim()).map((t: string) => t.trim()).slice(0, 10);
  if (typeof raw.favoriteThing === 'string' && raw.favoriteThing.trim()) value.favoriteThing = raw.favoriteThing.trim();
  if (typeof raw.dedication === 'string' && raw.dedication.trim()) value.dedication = raw.dedication.trim();
  else if (raw.dedication === null) value.dedication = null;
  Object.assign(value, extras.value);
  if (siblings.value.length) value.siblings = siblings.value;
  return { ok: true, value };
}

// Which photo a photo route acts on: the main character's (no ?sibling) or
// sibling N's (?sibling=N, 0-based, must already exist by name).
type PhotoSlot = { kind: 'main' } | { kind: 'sibling'; index: number };
function resolvePhotoSlot(req: Request, config: any): { ok: true; slot: PhotoSlot } | { ok: false; message: string } {
  const raw = req.query.sibling;
  if (raw === undefined) return { ok: true, slot: { kind: 'main' } };
  const index = Number(raw);
  const siblings = Array.isArray(config?.siblings) ? config.siblings : [];
  if (!Number.isInteger(index) || index < 0 || index >= siblings.length) return { ok: false, message: 'Unknown sibling.' };
  return { ok: true, slot: { kind: 'sibling', index } };
}
function photoOf(config: any, slot: PhotoSlot): { photoKey?: string; photoMimeType?: string } {
  return slot.kind === 'main' ? config : (config.siblings?.[slot.index] ?? {});
}
function withPhoto(config: any, slot: PhotoSlot, photo: { photoKey: string; photoMimeType: string; photoConsentAt: string } | null): any {
  const strip = (o: any) => {
    const { photoKey, photoMimeType, photoConsentAt, ...rest } = o ?? {};
    void photoKey; void photoMimeType; void photoConsentAt;
    return rest;
  };
  if (slot.kind === 'main') return photo ? { ...config, ...photo } : strip(config);
  const siblings = [...(config.siblings ?? [])];
  siblings[slot.index] = photo ? { ...siblings[slot.index], ...photo } : strip(siblings[slot.index]);
  return { ...config, siblings };
}

// Photo of the main character: only before the character is approved,
// since after approval the portrait (and so the look of the whole book) is
// locked.
function canChangeCharacterPhoto(book: { status: string; characterBible: unknown }): boolean {
  if (book.characterBible) return false;
  return ['DRAFT', 'STORY_PLAN_READY', 'CHARACTER_PREVIEW_READY', 'FAILED'].includes(book.status);
}

const photoUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    if ((ALLOWED_CHARACTER_PHOTO_TYPES as readonly string[]).includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPG, PNG or WebP photos are allowed.'));
  },
  limits: { fileSize: MAX_CHARACTER_PHOTO_BYTES, files: 1 },
});

function handlePhotoUpload(req: Request, res: Response, next: NextFunction) {
  photoUpload.single('photo')(req, res, (err: any) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: `Photo must be at most ${MAX_CHARACTER_PHOTO_BYTES / (1024 * 1024)}MB.` });
    }
    return res.status(400).json({ message: err.message || 'Only JPG, PNG or WebP photos are allowed.' });
  });
}

// ============================================================
// CREATE
// ============================================================
router.post('/', authenticate, requireApproved, async (req: Request, res: Response) => {
  const { language, title, character, illustrationStyle, pageCount, audioAddOnPurchased, fontId } = req.body ?? {};
  if (typeof language !== 'string' || !isSupportedLanguage(language)) {
    return res.status(400).json({ message: 'language must be KA or EN.' });
  }
  if (typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ message: 'title is required.' });
  }
  if (!character || typeof character !== 'object' || typeof character.name !== 'string' || !character.name.trim()) {
    return res.status(400).json({ message: 'character.name is required.' });
  }
  const sanitized = sanitizeCharacterInput(character);
  if (!sanitized.ok) return res.status(400).json({ message: sanitized.message });
  const style = illustrationStyle === undefined || illustrationStyle === null ? 'STORYBOOK_WATERCOLOR' : illustrationStyle;
  if (!isIllustrationStyle(style)) {
    return res.status(400).json({ message: 'Unknown illustration style.' });
  }
  if (fontId !== undefined && fontId !== null && !isBookFontId(fontId)) {
    return res.status(400).json({ message: 'Unknown font.' });
  }
  // Server decides the price — pageCount is the only thing the client
  // chooses, and even that is validated against the fixed allowed set
  // before calculateBookPrice() ever runs; a price field on the request
  // body (if any) is never read here at all.
  if (typeof pageCount !== 'number' || !isAllowedPageCount(pageCount)) {
    return res.status(400).json({ message: 'pageCount must be one of 5, 10, 15, 20.' });
  }
  const priceGel = calculateBookPrice(pageCount);
  const includesAudio = Boolean(audioAddOnPurchased);
  const audioPriceGel = calculateAudioPrice(includesAudio);
  const totalPriceGel = calculateTotalBookPrice(priceGel, includesAudio);

  const book = await prisma.bookProject.create({
    data: {
      userId: req.user!.id,
      language,
      title: title.trim(),
      illustrationStyle: style,
      characterConfig: { ...sanitized.value, fontId: isBookFontId(fontId) ? fontId : DEFAULT_BOOK_FONT } as any,
      priceGel,
      pageCount,
      audioAddOnPurchased: includesAudio,
      audioPriceGel,
      totalPriceGel,
    },
  });
  res.status(201).json({ data: book });
});

// ============================================================
// STYLE SAMPLES — public thumbnail per illustration style for the picker.
// Drawn once and cached in storage (see bookStyleSamples.ts). Registered
// before '/:id' routes and without auth so a plain <img src> works.
// ============================================================
router.get('/style-samples/:style', async (req: Request, res: Response) => {
  const style = req.params.style;
  if (!isIllustrationStyle(style)) return res.status(404).json({ message: 'Unknown illustration style.' });
  const image = await getStyleSample(style);
  if (!image) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).json({ message: 'Sample not available yet.' });
  }
  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  res.send(image);
});

// ============================================================
// SHARED BOOK — the public "read & listen" page behind the QR code on the
// back cover (/book/<token>). No login: the 144-bit token is the access
// key, the parent can switch it off (POST /:id/share), and only the story
// itself is exposed (no owner, no photos, no settings).
// ============================================================
async function sharedBookOr404(req: Request, res: Response) {
  const book = await findBookByShareToken(req.params.token);
  if (!book) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ message: 'Book not found.' });
    return null;
  }
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  return book;
}

// A page image URL carries ?v=<accepted event id>; that id changes whenever
// the picture does, so a versioned URL can be cached for good by the browser.
const IMMUTABLE_CACHE = 'private, max-age=31536000, immutable';
function pageImageCache(req: Request, fallback: string): string {
  return typeof req.query.v === 'string' && /^[\w-]{6,64}$/.test(req.query.v) ? IMMUTABLE_CACHE : fallback;
}

async function sendAsset(res: Response, key: string | null | undefined, mimeType: string | null | undefined, cache: string) {
  if (!key) return res.status(404).json({ message: 'Not found.' });
  try {
    const buffer = await readBookAsset(key);
    res.setHeader('Content-Type', mimeType || 'application/octet-stream');
    res.setHeader('Cache-Control', cache);
    return res.send(buffer);
  } catch {
    return res.status(404).json({ message: 'Not available.' });
  }
}

function coverAsset(book: { storyPlan: unknown; pages: Array<{ pageNumber: number; sceneSpec: unknown }> }) {
  const extras = readExtras(book.storyPlan);
  if (extras.coverKey) return { key: extras.coverKey, mimeType: extras.coverMimeType ?? 'image/png' };
  const first = book.pages.find((p) => (p.sceneSpec as any)?.imageKey);
  return first ? { key: (first.sceneSpec as any).imageKey as string, mimeType: ((first.sceneSpec as any).imageMimeType as string) ?? 'image/png' } : null;
}

async function readerPayload(book: NonNullable<Awaited<ReturnType<typeof findBookByShareToken>>>) {
  const extras = readExtras(book.storyPlan);
  const narrations = await latestNarrations(book.id);
  const narrated = new Set(narrations.map((n) => n.pageNumber));
  return {
    title: book.title,
    language: book.language,
    heroName: (book.characterBible as any)?.name ?? (book.characterConfig as any)?.name ?? null,
    dedication: (book.characterConfig as any)?.dedication ?? null,
    fontId: (book.characterConfig as any)?.fontId ?? null,
    blurb: extras.blurb ?? null,
    pageCount: book.pageCount,
    hasDedicatedCover: !!extras.coverKey,
    pages: book.pages.map((p) => ({ pageNumber: p.pageNumber, storyText: p.storyText ?? '', hasImage: !!(p.sceneSpec as any)?.imageKey, imageVersion: p.acceptedEventId ?? null, hasAudio: narrated.has(p.pageNumber) })),
    fullStoryAudio: narrations.length >= book.pageCount,
    createUrl: createBookUrl(book.language),
  };
}

router.get('/shared/:token', async (req: Request, res: Response) => {
  const book = await sharedBookOr404(req, res);
  if (!book) return;
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.json({ data: await readerPayload(book) });
});

router.get('/shared/:token/cover', async (req: Request, res: Response) => {
  const book = await sharedBookOr404(req, res);
  if (!book) return;
  const cover = coverAsset(book);
  return sendAsset(res, cover?.key, cover?.mimeType, 'private, max-age=3600');
});

router.get('/shared/:token/portrait', async (req: Request, res: Response) => {
  const book = await sharedBookOr404(req, res);
  if (!book) return;
  const bible = (book.characterBible ?? {}) as any;
  return sendAsset(res, bible.previewImageKey ?? (book.characterConfig as any)?.previewImageKey, bible.previewImageMimeType ?? (book.characterConfig as any)?.previewImageMimeType, 'private, max-age=3600');
});

router.get('/shared/:token/page/:pageNumber/image', async (req: Request, res: Response) => {
  const book = await sharedBookOr404(req, res);
  if (!book) return;
  const scene = book.pages.find((p) => p.pageNumber === Number(req.params.pageNumber))?.sceneSpec as any;
  return sendAsset(res, scene?.imageKey, scene?.imageMimeType ?? 'image/png', pageImageCache(req, 'private, max-age=3600'));
});

router.get('/shared/:token/audio/page/:pageNumber', async (req: Request, res: Response) => {
  const book = await sharedBookOr404(req, res);
  if (!book) return;
  const narration = (await latestNarrations(book.id)).find((n) => n.pageNumber === Number(req.params.pageNumber));
  return sendAsset(res, narration?.artifactKey, narration?.mimeType ?? 'audio/mpeg', 'private, max-age=3600');
});

router.get('/shared/:token/audio/full-story.mp3', async (req: Request, res: Response) => {
  const book = await sharedBookOr404(req, res);
  if (!book) return;
  const mp3 = await buildFullStoryMp3(book.id, book.pageCount);
  if (!mp3) return res.status(404).json({ message: 'The audiobook is not ready yet.' });
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Content-Disposition', attachmentHeader(book.title, 'mp3'));
  res.setHeader('Cache-Control', 'private, max-age=600');
  res.send(mp3);
});

// ============================================================
// MY BOOKS — list
// ============================================================
router.get('/', authenticate, async (req: Request, res: Response) => {
  const books = await prisma.bookProject.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      title: true,
      language: true,
      status: true,
      pdfStatus: true,
      createdAt: true,
      updatedAt: true,
      illustrationStyle: true,
      pageCount: true,
      priceGel: true,
      audioAddOnPurchased: true,
      animationAddOnPurchased: true,
      audioPriceGel: true,
      totalPriceGel: true,
      characterBible: true,
    },
  });
  // A paid book that ended FAILED is retried automatically, so the list
  // shows it as still being drawn (generationRecovering), never "failed".
  res.json({
    data: books.map(({ characterBible, ...book }) => ({ ...book, generationRecovering: book.status === 'FAILED' && characterBible != null })),
  });
});

// ============================================================
// GET ONE (with pages)
// ============================================================
router.get('/:id', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({
    where: { id: req.params.id },
    include: { pages: { orderBy: { pageNumber: 'asc' } } },
  });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  res.json({ data: book, mocked: isImageGenerationMocked(), devPaymentSimulationEnabled: isBookDevPaymentSimulationEnabled() });
});

// ============================================================
// UPDATE CHARACTER CONFIG (DRAFT only — nothing locked yet)
// ============================================================
router.put('/:id/character-config', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  if (book.status !== 'DRAFT') {
    return res.status(400).json({ message: 'Character setup can only be edited before the story plan is generated.' });
  }
  const { character, title } = req.body ?? {};
  if (character && typeof character !== 'object') return res.status(400).json({ message: 'Invalid character payload.' });
  let nextConfig: any = undefined;
  if (character) {
    if (typeof character.name !== 'string' || !character.name.trim()) return res.status(400).json({ message: 'character.name is required.' });
    const sanitized = sanitizeCharacterInput(character);
    if (!sanitized.ok) return res.status(400).json({ message: sanitized.message });
    // Keep the server-owned photo reference across edits.
    const existing = (book.characterConfig ?? {}) as any;
    nextConfig = { ...sanitized.value, ...(existing.fontId ? { fontId: existing.fontId } : {}), ...(existing.photoKey ? { photoKey: existing.photoKey, photoMimeType: existing.photoMimeType, photoConsentAt: existing.photoConsentAt } : {}) };
    // Sibling photos follow the sibling's name; a removed sibling's photo is deleted.
    const oldSiblings: SiblingConfig[] = Array.isArray(existing.siblings) ? existing.siblings : [];
    const keptKeys = new Set<string>();
    if (nextConfig.siblings) {
      nextConfig.siblings = nextConfig.siblings.map((s: SiblingConfig) => {
        const old = oldSiblings.find((o) => o.name === s.name && o.photoKey && !keptKeys.has(o.photoKey));
        if (!old?.photoKey) return s;
        keptKeys.add(old.photoKey);
        return { ...s, photoKey: old.photoKey, photoMimeType: old.photoMimeType, photoConsentAt: old.photoConsentAt };
      });
    }
    for (const o of oldSiblings) if (o.photoKey && !keptKeys.has(o.photoKey)) await deleteBookAsset(o.photoKey).catch(() => {});
  }

  const updated = await prisma.bookProject.update({
    where: { id: book.id },
    data: {
      characterConfig: nextConfig,
      title: typeof title === 'string' && title.trim() ? title.trim() : undefined,
    },
  });
  res.json({ data: updated });
});

// ============================================================
// BOOK FONT — the parent can change it at any time: it costs no image, so
// the only effect on a finished book is that the stored PDF goes STALE and
// "create PDF" builds it again in the new font (print copies are built on
// demand, so they always use the current font).
// ============================================================
router.put('/:id/font', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  const { fontId } = req.body ?? {};
  if (!isBookFontId(fontId)) return res.status(400).json({ message: 'Unknown font.' });
  const config = (book.characterConfig ?? {}) as any;
  if (config.fontId === fontId) return res.json({ data: book });
  // Not while a PDF is being written, so it can't finish in the old font
  // and still be marked CURRENT.
  if (book.pdfStatus === 'GENERATING') return res.status(409).json({ message: 'The PDF is being created right now. Try again in a moment.' });
  const updated = await prisma.bookProject.update({
    where: { id: book.id },
    data: {
      characterConfig: { ...config, fontId } as any,
      ...(book.pdfStatus === 'CURRENT' ? { pdfStatus: 'STALE' as const } : {}),
    },
  });
  res.json({ data: updated });
});

// ============================================================
// CHARACTER PHOTO (optional) — upload / view / remove
// ============================================================
router.post('/:id/character-photo', authenticate, handlePhotoUpload, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  if (!canChangeCharacterPhoto(book)) {
    return res.status(400).json({ message: 'The photo can only be changed before the character is approved.' });
  }
  if (!req.file) return res.status(400).json({ message: 'No photo was selected.' });
  const config = (book.characterConfig ?? {}) as any;
  const target = resolvePhotoSlot(req, config);
  if (!target.ok) return res.status(400).json({ message: target.message });
  // A photo of a child: the parent must explicitly confirm they are the
  // parent/guardian and agree the photo is sent to the AI image model.
  if (req.body?.consent !== 'true') {
    return res.status(400).json({ message: 'Please confirm you are the parent or guardian and agree to the photo being used for the illustrations.' });
  }

  let normalized: Awaited<ReturnType<typeof normalizeCharacterPhoto>>;
  try {
    normalized = await normalizeCharacterPhoto(req.file.buffer);
  } catch {
    return res.status(400).json({ message: 'This file could not be read as an image.' });
  }

  const previous = photoOf(config, target.slot).photoKey;
  const prefix = target.slot.kind === 'main' ? 'character-photo' : `sibling-${target.slot.index}-photo`;
  const key = `books/${book.id}/${prefix}-${Date.now().toString(36)}.jpg`;
  await storeBookAsset(key, normalized.buffer, normalized.mimeType);
  const updated = await prisma.bookProject.update({
    where: { id: book.id },
    data: { characterConfig: withPhoto(config, target.slot, { photoKey: key, photoMimeType: normalized.mimeType, photoConsentAt: new Date().toISOString() }) },
  });
  if (previous && previous !== key) await deleteBookAsset(previous).catch(() => {});
  res.status(201).json({ data: updated });
});

router.get('/:id/character-photo', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  const config = (book.characterConfig ?? {}) as any;
  const target = resolvePhotoSlot(req, config);
  if (!target.ok) return res.status(404).json({ message: target.message });
  const photo = photoOf(config, target.slot);
  if (!photo.photoKey) return res.status(404).json({ message: 'No photo uploaded.' });
  try {
    const buffer = await readBookAsset(photo.photoKey);
    res.setHeader('Content-Type', photo.photoMimeType || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  } catch {
    res.status(404).json({ message: 'Photo not found.' });
  }
});

router.delete('/:id/character-photo', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  if (!canChangeCharacterPhoto(book)) {
    return res.status(400).json({ message: 'The photo can only be changed before the character is approved.' });
  }
  const config = (book.characterConfig ?? {}) as any;
  const target = resolvePhotoSlot(req, config);
  if (!target.ok) return res.status(400).json({ message: target.message });
  const photoKey = photoOf(config, target.slot).photoKey;
  const updated = await prisma.bookProject.update({ where: { id: book.id }, data: { characterConfig: withPhoto(config, target.slot, null) } });
  if (photoKey) await deleteBookAsset(photoKey).catch(() => {});
  res.json({ data: updated });
});

router.patch('/:id/audio-upgrade', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });

  if (book.status === 'PAID' || book.status === 'FINAL_GENERATING' || book.status === 'FINAL_QA' || book.status === 'FINAL_READY' || book.status === 'COMPLETED') {
    return res.status(400).json({ message: 'Audio add-on cannot be changed after payment has been completed.' });
  }

  // Each add-on changes only when the request names it, so the audio and
  // animation toggles never reset each other.
  const audioAddOnPurchased = typeof req.body?.audioAddOnPurchased === 'boolean' ? req.body.audioAddOnPurchased : !!book.audioAddOnPurchased;
  const animationAddOnPurchased = typeof req.body?.animationAddOnPurchased === 'boolean' ? req.body.animationAddOnPurchased : !!book.animationAddOnPurchased;
  const audioPriceGel = calculateAudioPrice(audioAddOnPurchased);
  const totalPriceGel = calculateTotalBookPrice(book.priceGel, audioAddOnPurchased, animationAddOnPurchased);

  const updated = await prisma.bookProject.update({
    where: { id: book.id },
    data: {
      audioAddOnPurchased,
      animationAddOnPurchased,
      audioPriceGel,
      totalPriceGel,
    },
  });

  res.json({ data: updated });
});

// ============================================================
// STORY PLAN
// ============================================================
router.post('/:id/story-plan', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });

  if (book.status !== 'DRAFT') {
    if (book.status === 'STORY_PLAN_READY' && book.storyPlan) {
      return res.json({ data: book, note: 'Story plan already exists.' });
    }
    return res.status(400).json({ message: `Story plan cannot be generated from status ${book.status}.` });
  }

  const character = (book.characterConfig ?? {}) as unknown as CharacterConfig;
  let plan: StoryPlan;
  try {
    plan = await generateStoryPlan({ title: book.title, character, language: book.language, pageCount: book.pageCount });
  } catch (err) {
    if (err instanceof StoryTextGenerationError) {
      console.error(`[childrens-book] story text for ${book.id} failed:`, err.message);
      return res.status(502).json({ message: 'The story could not be written right now. Please try again.' });
    }
    throw err;
  }

  const claim = await prisma.bookProject.updateMany({
    where: { id: book.id, status: 'DRAFT' },
    data: { status: 'STORY_PLAN_READY', storyPlan: plan as any },
  });
  if (claim.count !== 1) {
    return res.status(409).json({ message: 'Story plan generation already in progress or completed.' });
  }

  await prisma.bookPage.createMany({
    data: plan.pages.map((p) => ({
      bookProjectId: book.id,
      pageNumber: p.pageNumber,
      storyText: p.storyText,
      sceneSpec: p as any,
    })),
    skipDuplicates: true,
  });

  const fresh = await prisma.bookProject.findUnique({ where: { id: book.id }, include: { pages: { orderBy: { pageNumber: 'asc' } } } });
  res.status(201).json({ data: fresh });
});

// ============================================================
// STORY TEXT REWRITE — for books generated before real story text existed,
// whose pages still carry the placeholder template. Rewrites only the words
// for the existing scenes (illustrations are kept, no image cost) and marks
// the PDF stale so it is rebuilt with the new text. Refused once every page
// has real text, so it can't be used to re-roll stories repeatedly.
// ============================================================
router.post('/:id/story-text/rewrite', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id }, include: { pages: { orderBy: { pageNumber: 'asc' } } } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  if (book.pages.length !== book.pageCount) return res.status(400).json({ message: 'This book has no story pages yet.' });
  if (!book.pages.some((p) => isPlaceholderStoryText(p.storyText))) {
    return res.status(400).json({ message: 'This book already has its story text.' });
  }

  const character = ((book.characterBible ?? book.characterConfig) ?? {}) as unknown as CharacterConfig;
  const scenes = book.pages.map((p) => {
    const spec = (p.sceneSpec ?? {}) as { sceneDescription?: string; emotion?: string };
    return { pageNumber: p.pageNumber, sceneDescription: spec.sceneDescription || character.name, emotion: spec.emotion };
  });

  let texts: Map<number, string>;
  try {
    texts = await writeStoryTexts({ title: book.title, character: { ...((book.characterConfig ?? {}) as any), ...character }, language: book.language, scenes });
  } catch (err) {
    if (err instanceof StoryTextGenerationError) {
      console.error(`[childrens-book] story text rewrite for ${book.id} failed:`, err.message);
      return res.status(502).json({ message: 'The story could not be written right now. Please try again.' });
    }
    throw err;
  }

  const plan = book.storyPlan as unknown as StoryPlan | null;
  await prisma.$transaction([
    ...book.pages.map((p) => prisma.bookPage.update({ where: { id: p.id }, data: { storyText: texts.get(p.pageNumber)! } })),
    prisma.bookProject.update({
      where: { id: book.id },
      data: {
        ...(plan ? { storyPlan: { ...plan, pages: plan.pages.map((pp) => ({ ...pp, storyText: texts.get(pp.pageNumber) ?? pp.storyText })) } as any } : {}),
        ...(book.pdfStatus === 'CURRENT' ? { pdfStatus: 'STALE' } : {}),
      },
    }),
  ]);

  const fresh = await prisma.bookProject.findUnique({ where: { id: book.id }, include: { pages: { orderBy: { pageNumber: 'asc' } } } });
  res.json({ data: fresh });
});

// ============================================================
// STORY TEXT REVIEW — text first, pictures second. After the story plan is
// written the parent reads every page, may edit the words, may ask for a
// new version, and approves. Only then can the first image (the character
// portrait) be generated, and every page illustration is later drawn from
// this approved text. Edits stay possible until payment (no page image
// exists yet); an edit after the preview was confirmed asks for the preview
// to be confirmed again.
// ============================================================
const TEXT_EDITABLE_STATUSES = ['STORY_PLAN_READY', 'CHARACTER_PREVIEW_READY', 'CHARACTER_APPROVED'];

async function saveStoryTextEdits(
  book: { id: string; storyPlan: unknown; status: string; previewConfirmedAt: Date | null; pages: Array<{ id: string; pageNumber: number }> },
  edits: StoryTextEdit[],
  planChanges: Partial<StoryPlan> = {},
) {
  const plan = book.storyPlan as unknown as StoryPlan;
  const byPage = new Map(edits.map((e) => [e.pageNumber, e.storyText]));
  const pagesToUpdate = book.pages.filter((p) => byPage.has(p.pageNumber));
  await prisma.$transaction([
    ...pagesToUpdate.map((p) => prisma.bookPage.update({ where: { id: p.id }, data: { storyText: byPage.get(p.pageNumber)! } })),
    prisma.bookProject.update({
      where: { id: book.id },
      data: {
        storyPlan: { ...plan, ...planChanges, pages: plan.pages.map((pp) => ({ ...pp, storyText: byPage.get(pp.pageNumber) ?? pp.storyText })) } as any,
        ...(book.status === 'CHARACTER_APPROVED' && book.previewConfirmedAt && edits.length ? { previewConfirmedAt: null } : {}),
      },
    }),
  ]);
}

async function loadBookWithPages(id: string) {
  return prisma.bookProject.findUnique({ where: { id }, include: { pages: { orderBy: { pageNumber: 'asc' } } } });
}

router.put('/:id/story-text', authenticate, async (req: Request, res: Response) => {
  const book = await loadBookWithPages(req.params.id);
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  if (!TEXT_EDITABLE_STATUSES.includes(book.status) || !book.storyPlan || book.pages.length !== book.pageCount) {
    return res.status(400).json({ message: `The story text cannot be edited from status ${book.status}.` });
  }
  const edits = validateStoryTextEdits(req.body?.pages, book.pages.map((p) => p.pageNumber));
  if (!edits.ok) return res.status(400).json({ message: edits.message });

  await saveStoryTextEdits(book, edits.value);
  res.json({ data: await loadBookWithPages(book.id) });
});

router.post('/:id/story-text/approve', authenticate, async (req: Request, res: Response) => {
  const book = await loadBookWithPages(req.params.id);
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  if (book.status !== 'STORY_PLAN_READY' || !book.storyPlan || book.pages.length !== book.pageCount) {
    return res.status(400).json({ message: `The story text cannot be approved from status ${book.status}.` });
  }
  // Optional: the editor sends its latest text with the approval so nothing
  // typed since the last save is lost.
  let edits: StoryTextEdit[] = [];
  if (req.body?.pages !== undefined) {
    const parsed = validateStoryTextEdits(req.body.pages, book.pages.map((p) => p.pageNumber));
    if (!parsed.ok) return res.status(400).json({ message: parsed.message });
    edits = parsed.value;
  }
  const finalTexts = new Map(book.pages.map((p) => [p.pageNumber, p.storyText]));
  for (const e of edits) finalTexts.set(e.pageNumber, e.storyText);
  // Mock mode (local/CI) keeps the template text on purpose, so the check
  // only applies where real story text is written.
  if (!isBookAiMocked() && [...finalTexts.values()].some((text) => isPlaceholderStoryText(text))) {
    return res.status(400).json({ message: 'Every page needs its story text before approval.' });
  }

  const plan = book.storyPlan as unknown as StoryPlan;
  await saveStoryTextEdits(book, edits, { textApprovedAt: plan.textApprovedAt ?? new Date().toISOString() });
  res.json({ data: await loadBookWithPages(book.id) });
});

router.post('/:id/story-text/regenerate', authenticate, async (req: Request, res: Response) => {
  const book = await loadBookWithPages(req.params.id);
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  const plan = book.storyPlan as unknown as StoryPlan | null;
  if (book.status !== 'STORY_PLAN_READY' || !plan || plan.textApprovedAt || book.pages.length !== book.pageCount) {
    return res.status(400).json({ message: 'A new version can only be written before the story text is approved.' });
  }
  const used = plan.textRegenerations ?? 0;
  if (used >= MAX_STORY_TEXT_REGENERATIONS) {
    return res.status(400).json({ message: 'No new versions are left for this book. You can still edit the text yourself.' });
  }

  // A new version is a NEW story (new plot, new scenes), not the same
  // scenes re-worded, and it is told to differ from the versions before it.
  const character = (book.characterConfig ?? {}) as unknown as CharacterConfig;
  const usedIdeas = plan.storyIdeas ?? [];
  let fresh: Awaited<ReturnType<typeof writeFreshStory>>;
  try {
    fresh = await writeFreshStory({
      title: book.title,
      character,
      language: book.language,
      pageCount: book.pageCount,
      idea: pickStoryIdea(usedIdeas),
      avoidPlots: [plan.pages.map((p) => p.sceneDescription).join(' / ').slice(0, 700)],
    });
  } catch (err) {
    if (err instanceof StoryTextGenerationError) {
      console.error(`[childrens-book] story text regenerate for ${book.id} failed:`, err.message);
      return res.status(502).json({ message: 'The story could not be written right now. Please try again.' });
    }
    throw err;
  }

  const newPages = planPagesFromFreshStory(character, fresh.pages);
  const byNumber = new Map(newPages.map((p) => [p.pageNumber, p]));
  await prisma.$transaction([
    ...book.pages.map((p) => prisma.bookPage.update({ where: { id: p.id }, data: { storyText: byNumber.get(p.pageNumber)!.storyText, sceneSpec: byNumber.get(p.pageNumber)! as any } })),
    prisma.bookProject.update({
      where: { id: book.id },
      data: { storyPlan: { ...plan, pages: newPages, textRegenerations: used + 1, storyIdeas: [...usedIdeas, fresh.idea] } as any },
    }),
  ]);
  res.json({ data: await loadBookWithPages(book.id) });
});

// ============================================================
// CHARACTER PREVIEW
// ============================================================
router.post('/:id/character-preview', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });

  // FAILED with a Character Bible is a paid book whose final generation
  // failed — it resumes via final-generation/start, never back into the
  // pre-payment preview stage.
  // CHARACTER_PREVIEW_READY is the "Regenerate" button on an unapproved
  // portrait (e.g. after the parent adds or changes the photo).
  const eligibleFromStates: string[] = book.characterBible ? ['STORY_PLAN_READY'] : ['STORY_PLAN_READY', 'CHARACTER_PREVIEW_READY', 'FAILED'];
  // Text first: a new book's first image waits for the parent to approve
  // the story text (see STORY TEXT REVIEW above).
  if (book.status === 'STORY_PLAN_READY' && !book.characterBible && !(book.storyPlan as unknown as StoryPlan | null)?.textApprovedAt) {
    return res.status(400).json({ message: 'Please read and approve the story text before the pictures are created.' });
  }
  if (eligibleFromStates.includes(book.status)) {
    const claim = await prisma.bookProject.updateMany({
      where: { id: book.id, status: { in: eligibleFromStates as any } },
      data: { status: 'CHARACTER_PREVIEW_GENERATING' },
    });
    if (claim.count !== 1) return res.status(409).json({ message: 'Character preview generation already starting elsewhere.' });
  } else if (book.status !== 'CHARACTER_PREVIEW_GENERATING') {
    return res.status(400).json({ message: `Character preview cannot be generated from status ${book.status}.` });
  }

  const character = (book.characterConfig ?? {}) as unknown as CharacterConfig;
  const previousAttempts = await prisma.bookGenerationEvent.count({
    where: { bookProjectId: book.id, operationType: 'CHARACTER_PREVIEW', revisionVersion: 0 },
  });
  const logicalOperationKey = buildLogicalOperationKey({ bookProjectId: book.id, operationType: 'CHARACTER_PREVIEW', pageNumber: null, revisionVersion: 0 });
  const attemptNumber = previousAttempts + 1;

  // Locked Phase 2B prompt rules (BODY PROPORTION LOCK / LINEWORK LOCK /
  // TEXT-SAFE LOCK) summarized here, not reproduced verbatim — the real
  // validated wording lives in scripts/gpt-image-2-character-pilot-2b.ts.
  const prompt = [
    `Children's storybook character design.`,
    illustrationStylePromptLine(book.illustrationStyle),
    `Character: ${character.name}${character.age ? `, age ${character.age}` : ''}.`,
    character.traits?.length ? `Traits: ${character.traits.join(', ')}.` : '',
    character.favoriteThing ? `Favorite thing: ${character.favoriteThing}.` : '',
    appearancePromptLine(character),
    siblingsPromptLine(character as any),
    (character as any).siblings?.length
      ? groupPortraitPromptLine(character.name, !!character.photoKey, (character as any).siblings)
      : character.photoKey ? photoReferencePromptLine() : '',
    'Consistent body proportions, clean linework, no readable text or letters anywhere in the image, reserve the upper-left 30% free of detail.',
  ].filter(Boolean).join(' ');

  // Main character's photo first, then each sibling's, in the order the
  // group-portrait prompt lists them.
  const siblingConfigs: SiblingConfig[] = (character as any).siblings ?? [];
  const referenceImages = [
    ...(await loadReferenceImage(character.photoKey, character.photoMimeType)),
    ...(await Promise.all(siblingConfigs.map((s) => loadReferenceImage(s.photoKey, s.photoMimeType)))).flat(),
  ];
  const started = new Date();
  const result = await generateBookImage({ prompt, size: '1024x1024', quality: 'low', referenceImages });
  const completed = new Date();

  const event = await prisma.bookGenerationEvent.create({
    data: {
      bookProjectId: book.id,
      pageNumber: null,
      operationType: 'CHARACTER_PREVIEW',
      logicalOperationKey,
      attemptNumber,
      revisionVersion: 0,
      deployment: result.deployment,
      quality: 'low',
      requestedSize: '1024x1024',
      requestId: result.success ? result.requestId : result.requestId,
      latencyMs: result.latencyMs,
      success: result.success,
      errorClassification: result.success ? null : result.errorClassification,
      startedAt: started,
      completedAt: completed,
    },
  });

  if (!result.success) {
    await prisma.bookProject.update({ where: { id: book.id }, data: { status: 'FAILED' } });
    return res.status(502).json({ message: 'Character preview generation failed.', errorClassification: result.errorClassification, mocked: isImageGenerationMocked() });
  }

  const imageKey = `books/${book.id}/character-preview-${event.id}.png`;
  await storeBookAsset(imageKey, result.buffer, result.mimeType);

  const updated = await prisma.bookProject.update({
    where: { id: book.id },
    data: {
      status: 'CHARACTER_PREVIEW_READY',
      characterConfig: { ...character, previewImageKey: imageKey, previewImageMimeType: result.mimeType, previewEventId: event.id } as any,
    },
  });

  res.status(201).json({ data: updated, eventId: event.id, mocked: isImageGenerationMocked() });
});

// ============================================================
// CHARACTER PREVIEW — image fetch (ownership-gated)
// ============================================================
router.get('/:id/character-preview/image', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  const config = (book.characterConfig ?? {}) as any;
  if (!config.previewImageKey) return res.status(404).json({ message: 'No character preview image yet.' });

  try {
    const buffer = await readBookAsset(config.previewImageKey);
    res.setHeader('Content-Type', config.previewImageMimeType || 'image/png');
    res.send(buffer);
  } catch {
    res.status(404).json({ message: 'Preview image not found.' });
  }
});

router.get('/:id/page/:pageNumber/image', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id }, include: { pages: true } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  const pageNumber = Number(req.params.pageNumber);
  const page = book.pages.find((entry) => entry.pageNumber === pageNumber);
  const scene = page?.sceneSpec as any;
  if (!page || !scene?.imageKey) return res.status(404).json({ message: 'Page illustration not found.' });

  try {
    const buffer = await readBookAsset(scene.imageKey);
    res.setHeader('Content-Type', scene.imageMimeType || 'image/png');
    res.setHeader('Cache-Control', pageImageCache(req, 'private, max-age=3600'));
    res.send(buffer);
  } catch {
    res.status(404).json({ message: 'Page illustration not available.' });
  }
});

// ============================================================
// CHARACTER APPROVAL — locks Character Bible / Style Bible
// ============================================================
router.post('/:id/character-approval', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  if (!canApproveCharacter({ status: book.status })) {
    return res.status(400).json({ message: `Character cannot be approved from status ${book.status}.` });
  }

  const character = (book.characterConfig ?? {}) as any;
  const characterBible = {
    name: character.name,
    age: character.age,
    traits: character.traits,
    favoriteThing: character.favoriteThing,
    appearance: character.appearance,
    extraCharacters: character.extraCharacters,
    siblings: (character.siblings ?? []).map((s: SiblingConfig) => ({ name: s.name, age: s.age, appearance: s.appearance })),
    previewImageKey: character.previewImageKey,
    previewImageMimeType: character.previewImageMimeType,
    // Kept for older readers of the Character Bible; every page now uses the
    // approved portrait as its reference (see loadCharacterReference).
    useReferencePortrait: !!character.photoKey || (character.siblings ?? []).some((s: SiblingConfig) => s.photoKey),
  };
  const styleBible = { illustrationStyle: book.illustrationStyle };

  const claim = await prisma.bookProject.updateMany({
    where: { id: book.id, status: 'CHARACTER_PREVIEW_READY' },
    data: { status: 'CHARACTER_APPROVED', characterBible: characterBible as any, styleBible: styleBible as any, characterBibleVersion: 1 },
  });
  if (claim.count !== 1) return res.status(409).json({ message: 'Character approval already in progress or completed.' });

  // Retention: once the portrait is approved the original photo is no longer
  // needed (final pages use the approved portrait as their reference), so
  // the child's photo is deleted right away.
  const siblingPhotoKeys = (character.siblings ?? []).map((s: SiblingConfig) => s.photoKey).filter(Boolean) as string[];
  if (character.photoKey || siblingPhotoKeys.length) {
    let cleaned = withPhoto(character, { kind: 'main' }, null);
    (character.siblings ?? []).forEach((_: unknown, index: number) => {
      cleaned = withPhoto(cleaned, { kind: 'sibling', index }, null);
    });
    for (const key of [character.photoKey, ...siblingPhotoKeys].filter(Boolean)) await deleteBookAsset(key).catch(() => {});
    await prisma.bookProject.update({
      where: { id: book.id },
      data: { characterConfig: { ...cleaned, photoDeletedAt: new Date().toISOString() } as any },
    });
  }

  const fresh = await prisma.bookProject.findUnique({ where: { id: book.id } });
  res.json({ data: fresh });
});

// ============================================================
// BOOK PREVIEW CONFIRMATION — the buyer has seen the full preview (cover,
// approved character, every page's text) and wants to continue to payment.
// Checkout and the dev payment simulation both refuse a book without it.
// ============================================================
router.post('/:id/preview-confirm', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  if (book.status !== 'CHARACTER_APPROVED' && book.status !== 'PAYMENT_PENDING') {
    return res.status(400).json({ message: `The preview cannot be confirmed from status ${book.status}.` });
  }
  const updated = book.previewConfirmedAt
    ? book
    : await prisma.bookProject.update({ where: { id: book.id }, data: { previewConfirmedAt: new Date() } });
  res.json({ data: updated });
});

// ============================================================
// DEV-ONLY PAYMENT SIMULATION — never active in production, never active
// without the explicit opt-in env flag (see bookMockConfig.ts). Mirrors
// what a real completed BOG webhook would do, without a real charge.
// ============================================================
router.post('/:id/payment/dev-simulate', authenticate, async (req: Request, res: Response) => {
  if (!isBookDevPaymentSimulationEnabled()) {
    return res.status(403).json({ message: 'Dev payment simulation is not enabled on this server.' });
  }
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  if (!book.previewConfirmedAt) return res.status(400).json({ message: 'Please review the book preview before paying.' });
  if (book.status === 'CHARACTER_APPROVED') {
    const claimed = await prisma.bookProject.updateMany({
      where: { id: book.id, status: 'CHARACTER_APPROVED' },
      data: { status: 'PAYMENT_PENDING' },
    });
    if (claimed.count !== 1) return res.status(409).json({ message: 'Book payment simulation already started.' });
  } else if (book.status !== 'PAYMENT_PENDING') {
    return res.status(400).json({ message: `Payment cannot be simulated from status ${book.status}.` });
  }

  // Deliberately create no BogPayment row and no external order in this
  // explicitly enabled local-only path.
  const result = await completeChildrensBookPurchase({ bookProjectId: book.id });
  if (result.handled) await startFinalGeneration(book.id);
  const fresh = await prisma.bookProject.findUnique({ where: { id: book.id } });
  res.json({ data: fresh, handled: result.handled });
});

// ============================================================
// FINAL GENERATION — start/resume. Claims the book and runs generation in
// the background (bookFinalGenerationService); the client polls
// /final-generation/status. Payment completion starts it automatically, so
// this route is only the manual Retry / resume path.
// ============================================================
router.post('/:id/final-generation/start', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });

  const outcome = await startFinalGeneration(book.id);
  if (outcome === 'NOT_ELIGIBLE' || outcome === 'NOT_FOUND') {
    return res.status(400).json({ message: `Final generation cannot start from status ${book.status}.` });
  }

  const fresh = await prisma.bookProject.findUnique({ where: { id: book.id }, include: { pages: { orderBy: { pageNumber: 'asc' } } } });
  res.status(202).json({ data: fresh, started: outcome === 'STARTED', mocked: isImageGenerationMocked() });
});
router.get('/:id/final-generation/status', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id }, include: { pages: { orderBy: { pageNumber: 'asc' } } } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  res.json({
    data: {
      status: book.status,
      pages: book.pages.map((p) => ({ pageNumber: p.pageNumber, imageGenerationStatus: p.imageGenerationStatus, qaStatus: p.qaStatus, accepted: !!p.acceptedEventId })),
    },
  });
});

// ============================================================
// REVISION — exactly one successful revision per book, atomic claim,
// failure never consumes it (see bookStateService.canClaimRevision).
// ============================================================
router.post('/:id/revision', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id }, include: { pages: true } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });

  const { pageNumber, note } = req.body ?? {};
  if (typeof pageNumber !== 'number' || !isValidPageNumber(pageNumber, book.pageCount)) {
    return res.status(400).json({ message: `pageNumber must be between 1 and ${book.pageCount}.` });
  }
  if (!canClaimRevision({ status: book.status, revisionUsed: book.revisionUsed })) {
    return res.status(400).json({ message: 'No revision is available for this book.' });
  }

  const claim = await prisma.bookProject.updateMany({
    where: { id: book.id, status: { in: ['FINAL_READY', 'COMPLETED'] }, revisionUsed: false },
    data: { status: 'REVISION_REQUESTED' },
  });
  if (claim.count !== 1) return res.status(409).json({ message: 'Revision already claimed elsewhere.' });

  await prisma.bookProject.update({ where: { id: book.id }, data: { status: 'REVISION_GENERATING' } });

  const page = book.pages.find((p) => p.pageNumber === pageNumber);
  if (!page) {
    await prisma.bookProject.update({ where: { id: book.id }, data: { status: 'FINAL_READY' } });
    return res.status(404).json({ message: 'Page not found.' });
  }

  const characterBible = book.characterBible as any;
  const styleBible = book.styleBible as any;
  const planPage = (book.storyPlan as unknown as StoryPlan)?.pages?.find((p) => p.pageNumber === pageNumber);
  const portraitReference = await loadCharacterReference(characterBible);
  const cast = readCast(book.storyPlan);
  const castSheet = cast?.sheetKey ? await loadReferenceImage(cast.sheetKey, cast.sheetMimeType) : [];
  const revisionReferences = [...portraitReference, ...castSheet];
  const prompt = [
    `Children's storybook illustration revision.`,
    illustrationStylePromptLine(styleBible?.illustrationStyle),
    `Character: ${characterBible?.name ?? ''}, consistent with the approved Character Bible.`,
    consistencyPromptLine(portraitReference.length > 0),
    pageStoryPromptLines(characterBible, page.storyText),
    appearancePromptLine(characterBible),
    pageCharactersPromptLines(characterBible, `${page.storyText ?? ''} ${note ?? ''} ${planPage && planPage.sceneSourceText === page.storyText?.trim() ? planPage.sceneDescription : ''}`),
    castPromptLine(cast, pageNumber, castSheet.length > 0),
    planPage && planPage.sceneSourceText === page.storyText?.trim() ? `Original scene: ${planPage.sceneDescription}.` : '',
    typeof note === 'string' && note.trim() ? `Requested change: ${note.trim()}.` : '',
    'The approved page text takes precedence over reference sheets and revision notes. Keep the exact species, setting and action described; include only companions present on this page.',
    'No readable text or letters anywhere in the image.',
  ].filter(Boolean).join(' ');

  const previousAttempts = await prisma.bookGenerationEvent.count({
    where: { bookProjectId: book.id, operationType: 'REVISION', pageNumber, revisionVersion: 1 },
  });
  const logicalOperationKey = buildLogicalOperationKey({ bookProjectId: book.id, operationType: 'REVISION', pageNumber, revisionVersion: 1 });

  const started = new Date();
  const result = await generateBookImage({ prompt, size: '1024x1024', quality: 'medium', referenceImages: revisionReferences });
  const completed = new Date();
  const qa = result.success
    ? await reviewBookScene({ buffer: result.buffer, storyText: page.storyText })
    : { status: 'FAIL' as const, notes: 'Image generation failed.' };

  const event = await prisma.bookGenerationEvent.create({
    data: {
      bookProjectId: book.id,
      pageNumber,
      operationType: 'REVISION',
      logicalOperationKey,
      attemptNumber: previousAttempts + 1,
      revisionVersion: 1,
      deployment: result.deployment,
      quality: 'medium',
      requestedSize: '1024x1024',
      requestId: result.success ? result.requestId : result.requestId,
      latencyMs: result.latencyMs,
      success: result.success && qa.status === 'PASS',
      errorClassification: result.success ? (qa.status === 'PASS' ? null : 'REQUEST_SCHEMA') : result.errorClassification,
      startedAt: started,
      completedAt: completed,
    },
  });

  if (result.success && qa.status === 'PASS') {
    const optimized = await optimizeBookIllustration(result.buffer, result.mimeType);
    const key = `books/${book.id}/events/${event.id}.${optimized.ext}`;
    await storeBookAsset(key, optimized.buffer, optimized.mimeType);
    const narrationProvider = getBookNarrationProvider();
    let revisedNarration: Awaited<ReturnType<typeof narrationProvider.generatePageNarration>> | null = null;
    if (book.audioAddOnPurchased) {
      try {
        revisedNarration = await narrationProvider.generatePageNarration({
          bookProjectId: book.id,
          pageNumber,
          revisionVersion: 1,
          language: narrationLanguageForBook(book.language),
          text: page.storyText ?? '',
        });
        await storeBookAsset(revisedNarration.storageKey, revisedNarration.buffer, revisedNarration.mimeType);
      } catch {
        await prisma.bookProject.update({ where: { id: book.id }, data: { status: 'FINAL_READY' } });
        return res.status(502).json({ message: 'The revised page audio could not be prepared; the revision remains available.' });
      }
    }

    if (revisedNarration) {
      await prisma.bookNarrationArtifact.upsert({
        where: { bookProjectId_pageNumber_revisionVersion: { bookProjectId: book.id, pageNumber, revisionVersion: 1 } },
        update: {
          status: 'READY',
          language: revisedNarration.language,
          mimeType: revisedNarration.mimeType,
          artifactKey: revisedNarration.storageKey,
          attemptCount: { increment: 1 },
        },
        create: {
          bookProjectId: book.id,
          pageNumber,
          revisionVersion: 1,
          status: 'READY',
          language: revisedNarration.language,
          mimeType: revisedNarration.mimeType,
          artifactKey: revisedNarration.storageKey,
          attemptCount: 1,
        },
      });
    }

    await prisma.bookPage.update({
      where: { id: page.id },
      data: { revisionVersion: 1, acceptedEventId: event.id, qaStatus: qa.status, sceneSpec: { ...(page.sceneSpec as any), imageKey: key, imageMimeType: optimized.mimeType, sceneQa: qa } as any },
    });
    await prisma.bookProject.update({ where: { id: book.id }, data: { status: 'FINAL_READY', revisionUsed: true, pdfStatus: 'STALE' } });
  } else {
    // Failure: revisionUsed stays false — the revision is still available.
    await prisma.bookProject.update({ where: { id: book.id }, data: { status: 'FINAL_READY' } });
  }

  const fresh = await prisma.bookProject.findUnique({ where: { id: book.id } });
  res.json({ data: fresh, eventId: event.id, qa: qa.status, mocked: isImageGenerationMocked() });
});

// ============================================================
// AUDIO STORY — mock-only in local dev
// ============================================================
router.get('/:id/audio/status', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id }, include: { narrationArtifacts: { orderBy: { pageNumber: 'asc' } } } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });

  res.json({
    data: {
      audioAddOnPurchased: !!book.audioAddOnPurchased,
      audioPriceGel: book.audioPriceGel,
      totalPriceGel: book.totalPriceGel,
      eligible: canGenerateNarration({ audioAddOnPurchased: !!book.audioAddOnPurchased, paymentStatus: book.status }),
      // Pages whose words changed after their narration was recorded.
      stalePages: staleNarrationPages(book.storyPlan, book.narrationArtifacts),
      artifacts: book.narrationArtifacts.map((artifact) => ({
        id: artifact.id,
        pageNumber: artifact.pageNumber,
        revisionVersion: artifact.revisionVersion,
        status: artifact.status,
        language: artifact.language,
        mimeType: artifact.mimeType,
      })),
    },
  });
});

type NarratedPage = { pageNumber: number; storyText: string | null };

// Synthesizes one page's narration, stores it, and creates/updates its
// artifact row at the given revisionVersion. Throws on provider/storage
// failure — callers decide how to surface that.
async function narrateAndSavePage(
  book: { id: string; language: string },
  page: NarratedPage,
  revisionVersion: number,
  narrationProvider: ReturnType<typeof getBookNarrationProvider>
) {
  const result = await narrationProvider.generatePageNarration({
    bookProjectId: book.id,
    pageNumber: page.pageNumber,
    revisionVersion,
    language: narrationLanguageForBook(book.language),
    text: page.storyText ?? '',
  });
  await storeBookAsset(result.storageKey, result.buffer, result.mimeType);
  return prisma.bookNarrationArtifact.upsert({
    where: { bookProjectId_pageNumber_revisionVersion: { bookProjectId: book.id, pageNumber: page.pageNumber, revisionVersion } },
    update: { status: 'READY', language: result.language, mimeType: result.mimeType, artifactKey: result.storageKey, attemptCount: { increment: 1 } },
    create: {
      bookProjectId: book.id,
      pageNumber: page.pageNumber,
      revisionVersion,
      status: 'READY',
      language: result.language,
      mimeType: result.mimeType,
      artifactKey: result.storageKey,
      attemptCount: 1,
    },
  });
}

function narrationFailureResponse(res: Response, err: unknown, pageNumber: number) {
  if (err instanceof AzureSpeechError || err instanceof GeminiTtsError) return res.status(err.status).json({ message: err.message });
  return res.status(502).json({ message: `Narration for page ${pageNumber} could not be generated.` });
}

function narrationArtifactDto(artifact: { id: string; pageNumber: number; revisionVersion: number; status: string; language: string; mimeType: string | null }) {
  return {
    id: artifact.id,
    pageNumber: artifact.pageNumber,
    revisionVersion: artifact.revisionVersion,
    status: artifact.status,
    language: artifact.language,
    mimeType: artifact.mimeType,
  };
}

// Narrates only the pages that don't have a READY narration yet, so a retry
// after a partial failure never re-synthesizes (and re-bills) finished
// pages. Full regeneration is audio/revision's job, below.
router.post('/:id/audio/generate', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id }, include: { pages: { orderBy: { pageNumber: 'asc' } } } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });

  if (!canGenerateNarration({ audioAddOnPurchased: !!book.audioAddOnPurchased, paymentStatus: book.status })) {
    return res.status(400).json({ message: 'Audio narration is only available for a paid, audio-enabled book.' });
  }

  const narrationProvider = getBookNarrationProvider();
  const ready = await prisma.bookNarrationArtifact.findMany({ where: { bookProjectId: book.id, status: 'READY', artifactKey: { not: null } } });
  const readyPages = new Set(ready.map((artifact) => artifact.pageNumber));
  const generated = [] as Awaited<ReturnType<typeof narrateAndSavePage>>[];
  for (const page of book.pages) {
    if (readyPages.has(page.pageNumber)) continue;
    try {
      generated.push(await narrateAndSavePage(book, page, 0, narrationProvider));
    } catch (err) {
      // Pages narrated before the failure are saved; re-running this
      // endpoint continues from the first missing page.
      return narrationFailureResponse(res, err, page.pageNumber);
    }
  }

  res.status(201).json({
    data: {
      audioAddOnPurchased: true,
      audioPriceGel: book.audioPriceGel,
      totalPriceGel: book.totalPriceGel,
      eligible: true,
      skippedPages: readyPages.size,
      artifacts: generated.map(narrationArtifactDto),
    },
  });
});

// Explicit regeneration of already-narrated audio (this re-bills Azure):
// one page when `pageNumber` is given, `onlyEdited: true` for the pages whose
// text changed after they were narrated, otherwise the whole book. Each page
// is re-synthesized at the revisionVersion it is currently served from. Free
// for the parent, so capped per book per day (claimNarrationRefresh).
router.post('/:id/audio/revision', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id }, include: { pages: { orderBy: { pageNumber: 'asc' } } } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });

  const hasPageNumber = req.body?.pageNumber !== undefined && req.body?.pageNumber !== null;
  const pageNumber = Number(req.body?.pageNumber);
  if (hasPageNumber && (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > book.pageCount)) {
    return res.status(400).json({ message: 'Invalid pageNumber for narration revision.' });
  }
  if (!canGenerateNarration({ audioAddOnPurchased: !!book.audioAddOnPurchased, paymentStatus: book.status })) {
    return res.status(400).json({ message: 'Audio narration revision is available only after payment.' });
  }

  const existing = await prisma.bookNarrationArtifact.findMany({ where: { bookProjectId: book.id, status: 'READY' }, orderBy: { revisionVersion: 'desc' } });
  const onlyEdited = req.body?.onlyEdited === true && !hasPageNumber;
  const stale = onlyEdited ? new Set(staleNarrationPages(book.storyPlan, existing)) : null;
  const pages = hasPageNumber
    ? book.pages.filter((page) => page.pageNumber === pageNumber)
    : stale ? book.pages.filter((page) => stale.has(page.pageNumber)) : book.pages;
  if (pages.length === 0) {
    if (onlyEdited) return res.status(201).json({ data: { artifacts: [] } });
    return res.status(404).json({ message: 'Page not found.' });
  }
  if (!(await claimNarrationRefresh(book.id, pages.length))) {
    return res.status(429).json({ code: 'NARRATION_REFRESH_LIMIT', message: 'The audio for this book was refreshed many times today. Try again tomorrow.' });
  }

  const narrationProvider = getBookNarrationProvider();
  const regenerated = [] as Awaited<ReturnType<typeof narrateAndSavePage>>[];
  for (const page of pages) {
    const servedVersion = existing.find((artifact) => artifact.pageNumber === page.pageNumber)?.revisionVersion ?? 0;
    try {
      regenerated.push(await narrateAndSavePage(book, page, servedVersion, narrationProvider));
    } catch (err) {
      return narrationFailureResponse(res, err, page.pageNumber);
    }
  }

  res.status(201).json({ data: { artifacts: regenerated.map(narrationArtifactDto) } });
});

router.get('/:id/audio/page/:pageNumber', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });

  const pageNumber = Number(req.params.pageNumber);
  const artifact = await prisma.bookNarrationArtifact.findFirst({
    where: { bookProjectId: book.id, pageNumber, status: 'READY' },
    orderBy: { revisionVersion: 'desc' },
  });

  if (!artifact || !artifact.artifactKey) {
    return res.status(404).json({ message: 'No narration has been generated for this page yet.' });
  }

  try {
    const buffer = await readBookAsset(artifact.artifactKey);
    res.setHeader('Content-Type', artifact.mimeType || 'audio/wav');
    res.send(buffer);
  } catch {
    res.status(404).json({ message: 'Narration file not available.' });
  }
});

router.get('/:id/audio/full-story', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  return res.json({ data: { available: canGenerateNarration({ audioAddOnPurchased: !!book.audioAddOnPurchased, paymentStatus: book.status }) } });
});

// The whole story as one MP3 file to download and keep.
router.get('/:id/audio/full-story.mp3', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  const mp3 = await buildFullStoryMp3(book.id, book.pageCount);
  if (!mp3) return res.status(404).json({ message: 'The audiobook is not ready yet.' });
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Content-Disposition', attachmentHeader(book.title, 'mp3'));
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(mp3);
});

// Cover picture for the reader and the book list (the dedicated cover, or
// page 1's picture for books drawn before covers existed).
router.get('/:id/cover/image', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id }, include: { pages: { orderBy: { pageNumber: 'asc' } } } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  const cover = coverAsset(book);
  return sendAsset(res, cover?.key, cover?.mimeType, 'private, max-age=600');
});

// Public read & listen link: on (default once the book is finished) or off.
// The PDF's back-cover QR code follows the switch, so the stored PDF is
// rebuilt when it changes. Turning it back on issues a NEW token, so an old
// printed or forwarded link stays dead.
router.post('/:id/share', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ message: 'enabled must be true or false.' });
  if (book.status !== 'FINAL_READY' && book.status !== 'COMPLETED') return res.status(400).json({ message: 'The book is not finished yet.' });
  const extras = readExtras(book.storyPlan);
  const enabled = req.body.enabled as boolean;
  const changed = enabled === !!extras.shareDisabled || (enabled && !extras.shareToken);
  if (changed) {
    await saveExtras(book.id, enabled ? { shareDisabled: false, shareToken: extras.shareDisabled || !extras.shareToken ? newShareToken() : extras.shareToken } : { shareDisabled: true });
    await prisma.bookProject.updateMany({ where: { id: book.id, pdfStatus: 'CURRENT' }, data: { pdfStatus: 'STALE' } });
    await buildAndStoreBookPdf(book.id);
  }
  const fresh = readExtras((await prisma.bookProject.findUnique({ where: { id: book.id }, select: { storyPlan: true } }))?.storyPlan);
  res.json({ data: { shareEnabled: !fresh.shareDisabled && !!fresh.shareToken, shareToken: fresh.shareDisabled ? null : fresh.shareToken ?? null } });
});

// ============================================================
// PDF
// ============================================================
// ============================================================
// PRINT PDF — a print-ready copy at the paper size the parent picks (A4,
// A5, A3, US Letter, square, or a custom size in mm, optional bleed). Built
// on demand from the finished pages and streamed back; nothing is stored
// and no image is generated, so the stored A4 PDF stays as it is.
// ============================================================
router.post('/:id/pdf/print', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id }, include: { pages: { orderBy: { pageNumber: 'asc' } } } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  const acceptedPageCount = book.pages.filter((p) => p.acceptedEventId).length;
  if (acceptedPageCount !== book.pageCount || (book.status !== 'FINAL_READY' && book.status !== 'COMPLETED')) {
    return res.status(400).json({ message: 'The book is not ready to print yet.' });
  }
  const settings = parsePrintSettings(req.body ?? {});
  if (!settings.ok) return res.status(400).json({ message: settings.message });

  const pdf = await buildBookPdf({
    title: book.title,
    dedication: (book.characterConfig as any)?.dedication ?? null,
    pageCount: book.pageCount,
    pages: await collectPdfPages(book.pages),
    print: settings.value,
    fontId: (book.characterConfig as any)?.fontId ?? null,
    ...(await pdfExtrasForBook(book)),
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="book-${book.id.slice(0, 8)}-${printFileSuffix(settings.value)}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
});

router.post('/:id/pdf', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id }, include: { pages: { select: { acceptedEventId: true } } } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });

  // Finished books get their PDF automatically, so a request for an
  // already-current PDF of a complete book just returns it (no rebuild).
  const { pages, ...bookData } = book;
  const complete = pages.filter((p) => p.acceptedEventId).length === book.pageCount && (book.status === 'FINAL_READY' || book.status === 'COMPLETED');
  if (complete && book.pdfStatus === 'CURRENT' && book.finalPdfBlobRef) return res.status(200).json({ data: bookData });
  const outcome = await buildAndStoreBookPdf(book.id);
  if (outcome === 'NOT_ELIGIBLE') return res.status(400).json({ message: 'PDF cannot be generated yet.' });
  if (outcome === 'IN_PROGRESS') return res.status(409).json({ message: 'PDF generation already in progress.' });
  if (outcome === 'FAILED') return res.status(500).json({ message: 'PDF generation failed.' });
  const fresh = await prisma.bookProject.findUnique({ where: { id: book.id } });
  res.status(201).json({ data: fresh });
});

// ============================================================
// PDF DOWNLOAD — repeated download never re-charges, re-generates, or
// consumes a revision; purely a read of whatever finalPdfBlobRef currently
// points at.
// ============================================================
router.get('/:id/pdf/download', authenticate, async (req: Request, res: Response) => {
  const book = await prisma.bookProject.findUnique({ where: { id: req.params.id } });
  if (!isOwner(book, req.user!.id)) return res.status(404).json({ message: 'Book not found.' });
  if (!book.finalPdfBlobRef) return res.status(404).json({ message: 'No PDF has been generated for this book yet.' });

  try {
    const buffer = await readBookAsset(book.finalPdfBlobRef);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', attachmentHeader(book.title, 'pdf'));
    res.send(buffer);
  } catch {
    res.status(404).json({ message: 'PDF file not available.' });
  }
});

export default router;
