/**
 * Free skill diagnostic - the shapes of the question bank (data only, no logic).
 * Exports: DiagnosticLang, Localized, BankQuestion, SkillDef, TrackDef.
 *
 * The bank is written in Georgian and English; any other site language gets the English text (the page chrome itself is translated in
 * all nine languages). Correct answers live ONLY on the server: a started session sends the question text and options, never the key.
 */
export type DiagnosticLang = 'ka' | 'en';
export type Localized<T> = Record<DiagnosticLang, T>;

export interface BankQuestion {
  id: string;
  /** Key into the track's `skills`. */
  skill: string;
  text: Localized<string>;
  options: Localized<string[]>;
  /** Index of the correct option (the same in both languages). */
  correct: number;
}

export interface SkillDef {
  label: Localized<string>;
  /** One concrete sentence on how to improve this skill (shown when the learner is below "strong"). */
  tip: Localized<string>;
}

export interface TrackDef {
  id: string;
  title: Localized<string>;
  skills: Record<string, SkillDef>;
  /** Lower-case words that make a published course a fit for this track (matched against title, category and description). */
  courseKeywords: string[];
  questions: BankQuestion[];
}
