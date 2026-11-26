import { Course, CourseLanguage } from '../types/lms';
import { LOCALE_NATIVE_NAMES, AgentLocale } from '../services/courseAgentService';

export function courseLanguageBadge(language: CourseLanguage, lang: 'ka' | 'en'): string {
  if (language === 'ENGLISH') return lang === 'ka' ? '🇬🇧 ინგლისურენოვანი' : '🇬🇧 English';
  if (language === 'BOTH') return lang === 'ka' ? '🇬🇪🇬🇧 ქართული / ინგლისური' : '🇬🇪🇬🇧 Georgian / English';
  return lang === 'ka' ? '🇬🇪 ქართულენოვანი' : '🇬🇪 Georgian';
}

// Languages a course is taught in: the explicit list when set, otherwise derived from the legacy enum.
export function effectiveTeachingLanguages(course: Pick<Course, 'language' | 'teachingLanguages'>): string[] {
  if (course.teachingLanguages && course.teachingLanguages.length > 0) return course.teachingLanguages;
  if (course.language === 'ENGLISH') return ['en'];
  if (course.language === 'BOTH') return ['ka', 'en'];
  return ['ka'];
}

// Keeps the legacy enum (catalog filter, older consumers) in step with the selected languages.
export function deriveLanguageEnum(codes: string[]): CourseLanguage {
  if (codes.length === 1 && codes[0] === 'ka') return 'GEORGIAN';
  if (codes.length === 1 && codes[0] === 'en') return 'ENGLISH';
  return 'BOTH';
}

// Badge text for cards and the course page. Courses with only ka and/or en keep the existing wording.
export function courseLanguagesBadge(course: Pick<Course, 'language' | 'teachingLanguages'>, lang: 'ka' | 'en'): string {
  const codes = effectiveTeachingLanguages(course);
  if (codes.every((c) => c === 'ka' || c === 'en')) return courseLanguageBadge(deriveLanguageEnum(codes), lang);
  return codes.map((c) => LOCALE_NATIVE_NAMES[c as AgentLocale] ?? c).join(' / ');
}
