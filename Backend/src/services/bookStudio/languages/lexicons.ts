/**
 * Book Studio — QA lexicons (plan §4 Stage 3, §9A.4). Owner-editable data, kept apart from the checking code.
 * Exports: EN_CLICHES, KA_CALQUES, KA_FILLERS, thresholds.
 *
 * VERIFY with the native-speaker editor: the Georgian lists are a starting set, not a complete style guide. A hit is a
 * *flag for review*, never proof of a mistake; the deterministic scan feeds the literary-editor prompt and the admin report.
 */

/** English filler and AI-cliché phrases (lower-case, matched as whole phrases). */
export const EN_CLICHES: readonly string[] = [
  "in today's fast-paced world", 'delve', 'tapestry', 'it is important to note', "it's important to note", 'in the realm of',
  'unlock the power', 'game-changer', 'navigate the complexities', 'a testament to', 'at the end of the day', 'embark on a journey',
  'ever-evolving', 'in conclusion,', 'let us dive', "let's dive",
];

/** Georgian calque / officialese patterns -> what to prefer. */
export const KA_CALQUES: ReadonlyArray<{ pattern: string; prefer: string }> = [
  { pattern: 'აქვს ადგილი', prefer: 'მოხდა / ხდება (პირდაპირი ზმნით)' },
  { pattern: 'ხორციელდება', prefer: 'კონკრეტული ზმნა (კეთდება, სრულდება, ტარდება)' },
  { pattern: 'განხორციელება', prefer: 'შესრულება, ჩატარება' },
  { pattern: 'მნიშვნელოვანი როლი ითამაშა', prefer: 'დიდად განსაზღვრა / დიდი წვლილი შეიტანა' },
  { pattern: 'ამა თუ იმ ფორმით', prefer: 'რაიმე სახით / კონკრეტულად დასახელება' },
  { pattern: 'წარმოადგენს თავისთავად', prefer: 'არის' },
  { pattern: 'მოცემულ ეტაპზე', prefer: 'ახლა' },
  { pattern: 'შესაბამისად', prefer: 'ამიტომ / ამის გამო' },
];

/** Georgian generic-opener / filler patterns typical of model text. */
export const KA_FILLERS: readonly string[] = [
  'დღევანდელ სწრაფად ცვალებად სამყაროში', 'ხშირად ვფიქრობთ', 'უდავოა, რომ', 'არავისთვის არის საიდუმლო', 'ერთი რამ ცხადია',
];

/** Gate thresholds (per 1,000 words / ratios). */
export const THRESHOLDS = {
  clichesPer1k: 2,
  calquesPer1k: 3,
  fillersPer1k: 1,
  minSentenceLengthStdDev: 3.5,
  maxRepeatedOpenerShare: 0.3,
  /** KA: Mkhedruli share of letters in a paragraph; below this the paragraph is "language leakage". */
  minMkhedruliShare: 0.85,
  /** Share of letters of any chapter that must be Mkhedruli in a KA book. */
  minMkhedruliShareChapter: 0.9,
} as const;
