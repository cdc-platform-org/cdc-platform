/**
 * Country / curriculum profile used by the Educator Hub's essay (writing)
 * assignments: grade bands, the school grading scale, written genres, exams
 * and default rubric criteria. One file per country in this folder; add a
 * country by creating a file and registering it in ./index.ts.
 *
 * Profiles are GUIDANCE for the AI and defaults for the teacher — every
 * rubric is editable in the UI, and schools may use their own scheme. Facts
 * are cited in each file's header so they can be re-checked.
 */

export interface GradeBand {
  id: string;
  /** Native label, e.g. "საბაზო (VII–IX)". */
  label: string;
  /** Default word range for an essay at this level (guidance). */
  words: { min: number; max: number };
}

export interface GradingScale {
  /** Short native description shown to the teacher, e.g. "10-ქულიანი". */
  label: string;
  /** Numeric scales: min/max/pass. Letter scales also list `letters` best-first. */
  min: number;
  max: number;
  pass: number;
  /** true when a bigger number is better (false for Germany's 1–6). */
  higherIsBetter: boolean;
  letters?: string[];
  /** One line for the AI on how marks are read in this country. */
  note: string;
}

export interface EssayGenre {
  id: string;
  /** Native name used in prompts and UI, e.g. "მსჯელობითი თხზულება". */
  label: string;
}

export interface RubricCriterionTemplate {
  id: 'content' | 'argument' | 'structure' | 'language' | 'length' | string;
  /** Native criterion name. */
  label: string;
  /** Share of the total, all criteria sum to 100. */
  weight: number;
  /** What a top answer shows (native language). */
  descriptor: string;
}

export interface CurriculumProfile {
  /** ISO-like id: GE, US, GB, AZ, DE, ES, FR, AM, TR, UA. */
  id: string;
  /** Native country name. */
  name: string;
  /** Language the AI writes in for this profile (Digital locale code). */
  language: 'ka' | 'en' | 'az' | 'de' | 'es' | 'fr' | 'hy' | 'tr' | 'uk';
  /** Name of the native-language & literature subject. */
  subject: string;
  gradeBands: GradeBand[];
  scale: GradingScale;
  genres: EssayGenre[];
  /** National exams with a written task, one short native line each. */
  exams: string[];
  criteria: RubricCriterionTemplate[];
  /** Country-specific rules the AI must respect (native or English). */
  conventions: string[];
}
