/**
 * Book Studio — Story & Character Bible schema (plan §9C.2). Zod, versioned by `schemaVersion`.
 * Exports: BIBLE_SCHEMA_VERSION, bibleSchema, Bible, characterSchema, Character, emptyBible(), lockPartForCharacter().
 *
 * The Bible is admin-written (or model-drafted then admin-edited) free text: every string is length-capped, and anything that
 * reaches a model prompt goes through bibleContext.ts, which fences it as data. Non-fiction projects use the same container
 * with `characters: []`. Image/voice/video fields are present now so later phases do not need a schema migration of the JSON.
 */
import { z } from 'zod';

export const BIBLE_SCHEMA_VERSION = 1;

const short = z.string().trim().max(200);
const text = z.string().trim().max(2000);
const list = (item: z.ZodType<string> = short) => z.array(item).max(60);
// Keys that later phases use as blob paths / SSML attributes are pinned NOW (no `..`, no markup), not left as free text.
const blobKey = z.string().regex(/^[a-z0-9][a-z0-9/_.-]{0,150}$/i, 'blob key').refine((k) => !k.includes('..'), 'no ..');
const voiceName = z.string().regex(/^[A-Za-z0-9:_-]{1,80}$/, 'voice name');
const ssmlStyle = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'ssml style');
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'hex colour like #1a2b3c');

export const characterSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'lowercase id, e.g. "mari"'),
  name: short.min(1),
  aliases: list().default([]),
  role: short,
  ageStory: short.optional(),
  ageAppearance: short.optional(),
  pronouns: short.optional(),
  physical: z.object({
    height: short.optional(), build: short.optional(), face: short.optional(), hair: short.optional(),
    eyes: short.optional(), skin: short.optional(), distinctiveMarks: list(),
  }).default({ distinctiveMarks: [] }),
  wardrobe: z.array(z.object({ id: short, context: short, description: text, colors: list() })).max(20).default([]),
  personality: z.object({
    traits: list(), motivations: text.optional(), flaws: text.optional(), arc: text.optional(),
    relationships: z.array(z.object({ characterId: short, type: short })).max(30).default([]),
  }).default({ traits: [], relationships: [] }),
  speech: z.object({ register: short.optional(), tics: list(), vocabularyLevel: short.optional(), sampleLines: list(text) }).default({ tics: [], sampleLines: [] }),
  voice: z.object({
    language: short.optional(), gender: short.optional(), ageRange: short.optional(), timbre: short.optional(), pace: short.optional(),
    pitch: short.optional(), accent: short.optional(), emotionRange: short.optional(),
    providerMap: z.object({ azureVoice: voiceName.optional(), ssmlStyle: ssmlStyle.optional(), fallbackVoices: z.array(voiceName).max(20) }).default({ fallbackVoices: [] }),
    sampleLine: text.optional(), approvedSampleKey: blobKey.optional(),
  }).default({ providerMap: { fallbackVoices: [] } }),
  visualRef: z.object({
    prompt: text.optional(),
    sheetKeys: z.object({ front: blobKey.optional(), side: blobKey.optional(), back: blobKey.optional(), expressions: z.array(blobKey).max(30) }).default({ expressions: [] }),
    referenceImageKeys: z.array(blobKey).max(30), seedNotes: text.optional(), lockedAt: short.optional(), qaScore: z.number().min(0).max(1).optional(),
  }).default({ sheetKeys: { expressions: [] }, referenceImageKeys: [] }),
});
export type Character = z.infer<typeof characterSchema>;

export const bibleSchema = z.object({
  meta: z.object({
    projectId: z.string().min(1),
    language: z.enum(['EN', 'KA']),
    genre: short,
    schemaVersion: z.literal(BIBLE_SCHEMA_VERSION),
  }),
  premise: z.object({
    logline: text, uniqueClaim: text, audience: text, tone: short, themes: list(), ageRange: short.optional(),
  }),
  world: z.object({
    rules: list(text), glossary: z.array(z.object({ term: short, meaning: text })).max(200).default([]),
    locations: z.array(z.object({ id: short, name: short, description: text, visualRef: short.optional() })).max(60).default([]),
    timeline: list(text), limits: list(text), dosAndDonts: list(text),
  }),
  style: z.object({
    voice: text, register: short, bannedPhrases: list(), quoteStyle: short.optional(), dashStyle: short.optional(),
    // name registry: canonical spelling (+ Georgian transliteration for Latin-script names in a KA book)
    nameRegistry: z.array(z.object({ name: short, transliteration: short.optional() })).max(200).default([]),
    // KA only (plan §9A.3): formal/informal address, dialect-neutral standard Georgian, preferred native equivalents
    addressForm: z.enum(['formal', 'informal']).optional(),
    preferredNative: z.array(z.object({ avoid: short, use: short })).max(100).default([]),
  }),
  visual: z.object({
    palette: z.array(z.object({ hex, role: short })).max(16).default([]),
    artDirection: text.optional(), linework: short.optional(), lighting: short.optional(), cameraVocabulary: list(),
    negativePrompts: list(), bannedElements: list(), typographyTokens: list(),
  }),
  characters: z.array(characterSchema).max(40),
  assets: z.object({ styleSamples: z.array(blobKey).max(60), characterSheets: z.array(blobKey).max(60), locationPlates: z.array(blobKey).max(60) }).default({ styleSamples: [], characterSheets: [], locationPlates: [] }),
}).superRefine((b, ctx) => {
  // Ids must be unique: the lock check and the prompt builders address characters/locations by id.
  const dup = (ids: string[]) => ids.find((id, n) => ids.indexOf(id) !== n);
  const c = dup(b.characters.map((x) => x.id));
  if (c) ctx.addIssue({ code: 'custom', path: ['characters'], message: `duplicate character id "${c}"` });
  const l = dup(b.world.locations.map((x) => x.id));
  if (l) ctx.addIssue({ code: 'custom', path: ['world', 'locations'], message: `duplicate location id "${l}"` });
});

export type Bible = z.infer<typeof bibleSchema>;

/** Starting point for a new project: valid, empty of creative content. */
export function emptyBible(projectId: string, language: 'EN' | 'KA', genre: string): Bible {
  return bibleSchema.parse({
    meta: { projectId, language, genre, schemaVersion: BIBLE_SCHEMA_VERSION },
    premise: { logline: '', uniqueClaim: '', audience: '', tone: '', themes: [] },
    world: { rules: [], glossary: [], locations: [], timeline: [], limits: [], dosAndDonts: [] },
    style: { voice: '', register: '', bannedPhrases: [], nameRegistry: [], preferredNative: [] },
    visual: { palette: [], cameraVocabulary: [], negativePrompts: [], bannedElements: [], typographyTokens: [] },
    characters: [],
  });
}

/** Lock keys are `visual` (whole visual block) or `character:<id>` (that character's visualRef + physical). */
export function lockPartForCharacter(id: string): string {
  return `character:${id}`;
}
export const LOCKABLE_PART = /^(visual|character:[a-z0-9][a-z0-9-]{0,39})$/;
