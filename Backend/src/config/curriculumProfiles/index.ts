/**
 * Registry of curriculum profiles (one file per country, see ./types.ts).
 * Exports: CURRICULUM_PROFILES, getCurriculumProfile, defaultProfileForLocale.
 */
import type { CurriculumProfile } from './types';
import { GE } from './ge';
import { US } from './us';
import { GB } from './gb';
import { DE } from './de';
import { FR } from './fr';
import { ES } from './es';
import { UA } from './ua';
import { TR } from './tr';
import { AZ } from './az';
import { AM } from './am';

export type { CurriculumProfile, GradeBand, GradingScale, EssayGenre, RubricCriterionTemplate } from './types';

export const CURRICULUM_PROFILES: readonly CurriculumProfile[] = [GE, US, GB, DE, FR, ES, UA, TR, AZ, AM];

export function getCurriculumProfile(id: string): CurriculumProfile | undefined {
  return CURRICULUM_PROFILES.find(profile => profile.id === id);
}

// Site locale -> the country a teacher using it most likely works in.
const LOCALE_DEFAULT: Record<string, string> = { ka: 'GE', en: 'US', de: 'DE', fr: 'FR', es: 'ES', uk: 'UA', tr: 'TR', az: 'AZ', hy: 'AM' };

export function defaultProfileForLocale(locale: string | undefined): CurriculumProfile {
  return getCurriculumProfile(LOCALE_DEFAULT[locale ?? ''] ?? 'GE') ?? CURRICULUM_PROFILES[0];
}
