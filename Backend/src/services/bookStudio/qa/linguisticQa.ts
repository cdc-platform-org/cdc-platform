/**
 * Book Studio — deterministic linguistic QA for a chapter (plan §4 Stage 3, §9A.4). No model involved, unit-tested.
 * Exports: QaIssue, QaReport, runQa, scriptShare, languageShare, assertOutputLanguage, LanguageGuardError.
 *
 * EN: cliché lexicon hits per 1k words, sentence-length variance, repeated sentence openers.
 * KA: all of the above with the calque/filler lexicons, plus script purity (Mkhedruli share per paragraph, stray Cyrillic/Latin runs
 *     outside the name registry), Unicode hygiene (NFC, historic/Mtavruli letters, double spaces, quote and dash conventions).
 * A metric over its threshold is an ERROR (the chapter cannot reach the admin gate as "ready"); style hygiene items are WARNINGs.
 */
import { EN_CLICHES, KA_CALQUES, KA_FILLERS, THRESHOLDS } from '../languages/lexicons';
import { countWords } from '../../../schemas/bookStudioManuscript';

export interface QaHit { paragraph: number; phrase: string; code: 'CLICHE_DENSITY' | 'CALQUE_DENSITY' | 'FILLER_DENSITY' | 'BANNED_PHRASE' }
export interface QaIssue { code: string; severity: 'ERROR' | 'WARNING'; detail: string; paragraph?: number }
export interface QaReport {
  language: 'EN' | 'KA';
  ok: boolean;
  words: number;
  metrics: { clichesPer1k: number; calquesPer1k: number; fillersPer1k: number; sentenceLengthStdDev: number; repeatedOpenerShare: number; mkhedruliShare: number | null };
  issues: QaIssue[];
  /** Where each lexicon phrase occurs, so a rewrite can target exactly those paragraphs. */
  hits: QaHit[];
}

const MIN_LENGTH_SHARE = 0.5; // below half of the planned length the chapter is treated as under-delivered, never padded
const MKHEDRULI = /[ა-ჺჽ-ჿ]/gu;
const HISTORIC_OR_MTAVRULI = /[Ⴀ-჏ⴀ-⴯Ა-Ჿ]/u;
const CYRILLIC = /\p{Script=Cyrillic}+/gu;
const LATIN_RUN = /[A-Za-z][A-Za-z'’\-]*/g;

export class LanguageGuardError extends Error {
  readonly notCharged = false;
  constructor(message: string) { super(message); this.name = 'LanguageGuardError'; }
}

const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length;
const mkhedruliCount = (s: string) => (s.match(MKHEDRULI) ?? []).length;

/** Share of letters that are Mkhedruli (0..1); text with no letters counts as 1 (nothing to object to). */
export function scriptShare(text: string): number {
  const n = letters(text);
  return n === 0 ? 1 : mkhedruliCount(text) / n;
}
export const languageShare = scriptShare;

/**
 * KA creative output must actually be Georgian (plan §9A.3): rejects English-drafted-then-pasted output. EN output must not be
 * mostly Georgian. `allowedLatin` = brand/proper names from the registry, ignored in the ratio.
 */
export function assertOutputLanguage(language: 'EN' | 'KA', text: string, allowedLatin: string[] = []): void {
  let probe = text;
  for (const name of allowedLatin) if (name) probe = probe.split(name).join(' ');
  if (letters(probe) === 0) throw new LanguageGuardError('The output contains no text.');
  const share = scriptShare(probe);
  if (language === 'KA' && share < THRESHOLDS.minMkhedruliShareChapter) {
    throw new LanguageGuardError(`KA output is only ${(share * 100).toFixed(0)}% Georgian script; the pipeline never drafts in another language and translates.`);
  }
  if (language === 'EN' && share > 0.2) throw new LanguageGuardError('EN output contains a large share of Georgian script.');
}

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?…])\s+|\n+/u).map((s) => s.trim()).filter((s) => countWords(s) > 0);
}
function stdDev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
}
const count = (haystack: string, needle: string) => (needle ? haystack.split(needle).length - 1 : 0);

export function runQa(language: 'EN' | 'KA', paragraphs: string[], opts: { allowedLatin?: string[]; bannedPhrases?: string[]; targetWords?: number } = {}): QaReport {
  const issues: QaIssue[] = [];
  const hits: QaHit[] = [];
  const full = paragraphs.join('\n\n');
  const words = countWords(full);
  const per1k = (n: number) => (words === 0 ? 0 : (n / words) * 1000);
  
  const sents = sentences(full);
  const lengths = sents.map(countWords);
  const openers = sents.map((s) => (s.match(/[\p{L}\p{N}]+/u)?.[0] ?? '').toLowerCase()).filter(Boolean);
  const freq = new Map<string, number>();
  for (const o of openers) freq.set(o, (freq.get(o) ?? 0) + 1);
  const repeatedOpenerShare = openers.length >= 8 ? Math.max(...freq.values()) / openers.length : 0;

  const scan = (phrases: readonly string[], code: QaHit['code'], ci: boolean): number => {
    let n = 0;
    paragraphs.forEach((p, i) => {
      const hay = ci ? p.toLowerCase() : p;
      for (const phrase of phrases) {
        const needle = ci ? phrase.toLowerCase() : phrase;
        const c = count(hay, needle);
        if (c > 0) { n += c; hits.push({ paragraph: i + 1, phrase, code }); }
      }
    });
    return n;
  };
  const cliches = language === 'EN' ? scan(EN_CLICHES, 'CLICHE_DENSITY', true) : 0;
  const calques = language === 'KA' ? scan(KA_CALQUES.map((c) => c.pattern), 'CALQUE_DENSITY', false) : 0;
  const fillers = language === 'KA' ? scan(KA_FILLERS, 'FILLER_DENSITY', false) : 0;
  const banned = scan((opts.bannedPhrases ?? []).filter(Boolean), 'BANNED_PHRASE', true);

  if (opts.targetWords && words < opts.targetWords * MIN_LENGTH_SHARE) {
    issues.push({ code: 'TOO_SHORT', severity: 'ERROR', detail: `${words} words, the plan asks for about ${opts.targetWords} (min ${Math.round(opts.targetWords * MIN_LENGTH_SHARE)})` });
  }
  if (words === 0) issues.push({ code: 'EMPTY', severity: 'ERROR', detail: 'the chapter has no text' });
  const m = { clichesPer1k: round(per1k(cliches)), calquesPer1k: round(per1k(calques)), fillersPer1k: round(per1k(fillers)), sentenceLengthStdDev: round(stdDev(lengths)), repeatedOpenerShare: round(repeatedOpenerShare), mkhedruliShare: null as number | null };

  if (m.clichesPer1k > THRESHOLDS.clichesPer1k) issues.push({ code: 'CLICHE_DENSITY', severity: 'ERROR', detail: `${m.clichesPer1k} cliché hits per 1k words (max ${THRESHOLDS.clichesPer1k})` });
  if (m.calquesPer1k > THRESHOLDS.calquesPer1k) issues.push({ code: 'CALQUE_DENSITY', severity: 'ERROR', detail: `${m.calquesPer1k} calque hits per 1k words (max ${THRESHOLDS.calquesPer1k})` });
  if (m.fillersPer1k > THRESHOLDS.fillersPer1k) issues.push({ code: 'FILLER_DENSITY', severity: 'ERROR', detail: `${m.fillersPer1k} filler hits per 1k words (max ${THRESHOLDS.fillersPer1k})` });
  if (banned > 0) issues.push({ code: 'BANNED_PHRASE', severity: 'ERROR', detail: `${banned} banned phrase(s) from the style bible` });
  if (lengths.length >= 8 && m.sentenceLengthStdDev < THRESHOLDS.minSentenceLengthStdDev) issues.push({ code: 'UNIFORM_RHYTHM', severity: 'ERROR', detail: `sentence-length spread ${m.sentenceLengthStdDev} (min ${THRESHOLDS.minSentenceLengthStdDev})` });
  if (m.repeatedOpenerShare > THRESHOLDS.maxRepeatedOpenerShare) issues.push({ code: 'REPEATED_OPENERS', severity: 'ERROR', detail: `${Math.round(m.repeatedOpenerShare * 100)}% of sentences start with the same word` });

  if (language === 'KA') {
    const allowed = (opts.allowedLatin ?? []).filter(Boolean);
    paragraphs.forEach((p, i) => {
      let probe = p;
      for (const a of allowed) probe = probe.split(a).join(' ');
      if (letters(probe) >= 12 && scriptShare(probe) < THRESHOLDS.minMkhedruliShare) issues.push({ code: 'LANGUAGE_LEAKAGE', severity: 'ERROR', detail: `Mkhedruli share ${(scriptShare(probe) * 100).toFixed(0)}% (min ${THRESHOLDS.minMkhedruliShare * 100}%)`, paragraph: i + 1 });
      const cyr = probe.match(CYRILLIC);
      if (cyr) issues.push({ code: 'CYRILLIC_RUN', severity: 'ERROR', detail: `Cyrillic text: ${cyr.slice(0, 3).join(', ')}`, paragraph: i + 1 });
      const lat = (probe.match(LATIN_RUN) ?? []).filter((w) => w.length > 1);
      if (lat.length) issues.push({ code: 'LATIN_RUN', severity: 'ERROR', detail: `Latin words outside the name registry: ${[...new Set(lat)].slice(0, 5).join(', ')}`, paragraph: i + 1 });
      if (p !== p.normalize('NFC')) issues.push({ code: 'NOT_NFC', severity: 'ERROR', detail: 'text is not NFC-normalised', paragraph: i + 1 });
      if (HISTORIC_OR_MTAVRULI.test(p)) issues.push({ code: 'UNEXPECTED_LETTER_FORM', severity: 'WARNING', detail: 'Mtavruli/Asomtavruli/Nuskhuri letters found', paragraph: i + 1 });
      if (/ {2,}/.test(p)) issues.push({ code: 'DOUBLE_SPACE', severity: 'WARNING', detail: 'double space', paragraph: i + 1 });
      if (/"/.test(p) || /[«»]/.test(p)) issues.push({ code: 'QUOTE_STYLE', severity: 'WARNING', detail: 'use Georgian quotation marks „ “', paragraph: i + 1 });
      if (/\s-\s/.test(p)) issues.push({ code: 'DASH_STYLE', severity: 'WARNING', detail: 'use an en/em dash (–) instead of a hyphen between spaces', paragraph: i + 1 });
    });
    m.mkhedruliShare = round(scriptShare(allowed.reduce((acc, a) => acc.split(a).join(' '), full)));
  }

  return { language, ok: !issues.some((i) => i.severity === 'ERROR'), words, metrics: m, issues, hits };
}

const round = (n: number) => Math.round(n * 100) / 100;
