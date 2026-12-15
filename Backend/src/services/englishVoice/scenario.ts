/**
 * English voice practice - the pure rules (no database, no model), shared by the service and its tests.
 * Exports: isEnglishCourse, practiceModeFor, roleFor, extractEnglishPhrases, MAX_ROLEPLAY_REPLICAS, LEARNER_ANSWERS_PER_SESSION, ROLES.
 *
 * Every 3rd lesson of an English course (3, 6, 9, ...) is a full roleplay; the others are a phrase-pronunciation drill.
 * A roleplay is at most 12 replicas: the agent asks 6 times, the learner answers 6 times, and the 6th answer gets the written
 * feedback instead of another question - a hard bound on the model calls one session can cost.
 */

export const MAX_ROLEPLAY_REPLICAS = 12;
export const LEARNER_ANSWERS_PER_SESSION = MAX_ROLEPLAY_REPLICAS / 2;

export type PracticeMode = 'DRILL' | 'ROLEPLAY';
export type RoleKey = 'INVESTOR' | 'CLIENT' | 'PARTNER' | 'CONTACT';

export const ROLES: Record<RoleKey, { title: string; brief: string }> = {
  INVESTOR: {
    title: 'Investor',
    brief: 'an early-stage venture investor hearing the founder pitch; you probe traction, metrics (MRR, ARR, CAC, LTV, runway), the team, the market and how the money will be used',
  },
  CLIENT: {
    title: 'Client',
    brief: 'a potential B2B client watching a product demo; you ask about your own problem, features, price, onboarding, security and support, and you raise polite objections',
  },
  PARTNER: {
    title: 'Partner',
    brief: 'a potential business partner negotiating a deal; you discuss what each side brings, terms, revenue share, timelines and risks, and you push back on unclear points',
  },
  CONTACT: {
    title: 'Industry contact',
    brief: 'a busy professional the founder met at a networking event or reached by a cold email; you ask who they are, what they want from you and why you should help',
  },
};

// Course / lesson text that marks an English-language course, in every site language.
const ENGLISH = /\benglish\b|ინგლისურ|английск|англійськ|\bingilis|anglais|inglés|\bingles\b|englisch|ingilizce|İngilizce|անգլերեն/i;

export function isEnglishCourse(texts: Array<string | null | undefined>): boolean {
  return texts.some((t) => !!t && ENGLISH.test(t));
}

/** Lesson 3, 6, 9, ... of a course (1-based) is a roleplay; every other lesson is a drill. */
export function practiceModeFor(lessonNumber: number): PracticeMode {
  return lessonNumber > 0 && lessonNumber % 3 === 0 ? 'ROLEPLAY' : 'DRILL';
}

const ROLE_HINTS: Array<[RoleKey, RegExp]> = [
  ['INVESTOR', /investor|pitch|funding|fundrais|venture|\bvc\b|seed round|equity|valuation|runway|\bmrr\b|\barr\b|ინვესტ|პიჩ/i],
  ['CLIENT', /demo|client|customer|sales|onboarding|pricing|კლიენტ|მომხმარებ|გაყიდვ|დემო/i],
  ['PARTNER', /negotiat|partner|deal|contract|term sheet|მოლაპარაკ|პარტნიორ|გარიგებ/i],
  ['CONTACT', /cold (email|outreach)|outreach|network|linkedin|introduc|ნეთვორქ|გაცნობ/i],
];

/** The role the agent plays, from the lesson text (the first hint that matches, in the order above); a partner by default. */
export function roleFor(text: string): RoleKey {
  for (const [role, re] of ROLE_HINTS) if (re.test(text)) return role;
  return 'PARTNER';
}

/**
 * English phrases already in the lesson text (lesson texts are often Georgian with English examples): runs of 3-14 Latin-script
 * words, cut at sentence ends, without duplicates. Free - the model is only asked for phrases when fewer than 4 are found.
 */
export function extractEnglishPhrases(text: string, max = 8): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  // Links and markup are never something to say out loud: drop them before looking for sentences.
  const plain = text.replace(/https?:\/\/\S+|www\.\S+/g, ' ').replace(/<[^>\n]*>/g, ' ');
  const runs = plain.match(/[A-Za-z][A-Za-z0-9'’,%$\- ]*[A-Za-z0-9%$.!?]/g) ?? [];
  for (const run of runs) {
    for (const piece of run.split(/(?<=[.!?])\s+/)) {
      const phrase = piece.replace(/\s+/g, ' ').trim().replace(/^[,\-\s]+|[,\-\s]+$/g, '');
      const words = phrase.split(' ').filter((w) => /[A-Za-z]/.test(w));
      // A whole sentence only (it ends with . ! or ?): fragments of mixed-language lines are not drill material.
      if (words.length < 3 || words.length > 14 || !/[.!?]$/.test(phrase)) continue;
      // Code, addresses and all-caps acronym lists are not speaking practice.
      if (/https?:|www\.|[{}<>=;_/\\]/.test(phrase) || phrase === phrase.toUpperCase()) continue;
      const key = phrase.toLowerCase().replace(/[.!?]$/, '');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(phrase);
      if (out.length >= max) return out;
    }
  }
  return out;
}
