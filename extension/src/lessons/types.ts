/**
 * Lesson format (data, not code). Lessons live as JSON in ./data and are checked by
 * ./validate.ts at build/test time; ./lesson.schema.json is the same contract as JSON Schema
 * for authors and external tools. The help chat's "Show me" answers reuse LessonStep.
 */

export type Lang = 'ka' | 'en';
export type OfficeApp = 'excel' | 'word' | 'powerpoint' | 'start';
export type Level = 'start' | 'beginner' | 'intermediate';

/** Text in both UI languages. */
export interface I18nText {
  ka: string;
  en: string;
}

/**
 * One way to find an on-screen element. The resolver tries a target's strategies in order.
 * - automationId: matches data-automation-id, data-unique-id, data-automationid or id (exact)
 * - ariaLabel:    exact aria-label in ka or en (case-insensitive); the Office UI language decides which hits
 * - roleText:     an element with this role whose visible text / aria-label equals one of the texts
 * - css:          last-resort CSS selector
 */
export type TargetStrategy =
  | { kind: 'automationId'; value: string }
  | { kind: 'ariaLabel'; value: { ka?: string; en: string } }
  | { kind: 'roleText'; role: string; text: { ka?: string; en: string } }
  | { kind: 'css'; value: string };

export interface Target {
  strategies: TargetStrategy[];
  /** true when at least one strategy was checked against the live Office UI. */
  verified?: boolean;
}

export type AdvanceOn =
  | { type: 'click' }
  | { type: 'elementVisible'; target: Target }
  | { type: 'formulaBarMatches'; regex: string }
  /** No target to watch: the learner presses "I did it" / "Next". */
  | { type: 'manual' };

export interface LessonStep {
  /** Omitted for a step that only explains (shown as a centred card). */
  target?: Target;
  text: I18nText;
  /** Button name exactly as shown on screen, per UI language. */
  buttonName?: I18nText;
  shortcut?: string;
  advanceOn: AdvanceOn;
  /** Pre-generated narration; the Voice button is hidden when absent. */
  audio?: Partial<I18nText>;
  /** Shown on the "not found" card (what the button looks like, where it lives). */
  fallback?: I18nText;
}

export type CellExpected = { regex: string } | { value: string };

export type PracticeCheck =
  | { type: 'cellFormula'; cell: string; expected: CellExpected }
  | { type: 'cellValue'; cell: string; expected: CellExpected }
  /** A toggle button (e.g. Bold) shows aria-pressed=true while `cell` is selected. */
  | { type: 'buttonPressed'; cell: string; button: Target }
  | { type: 'elementExists'; target: Target }
  | { type: 'manual' };

export interface CommonMistake {
  /** Regex tested against the normalized formula-bar text (or cell value). */
  match: string;
  explain: I18nText;
}

export interface Practice {
  task: I18nText;
  check: PracticeCheck;
  hints: I18nText[];
  commonMistakes: CommonMistake[];
  /** Steps the hand plays at help level 2 ("show me where"). */
  showWhere?: LessonStep[];
  answer?: I18nText;
  explanation?: I18nText;
  similarTask?: I18nText;
}

export interface Lesson {
  id: string;
  app: OfficeApp;
  level: Level;
  order: number;
  title: I18nText;
  summary: I18nText;
  keywords: string[];
  /** Where to open the lesson when the active tab is not an Office page. */
  startUrl?: string;
  steps: LessonStep[];
  practice?: Practice;
}
