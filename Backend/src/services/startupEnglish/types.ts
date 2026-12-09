/**
 * Flagship "Startup English" course - shapes of its curriculum and source catalogue (data only).
 * The data lives in sources.ts and curriculum/; render.ts turns it into lesson text; seed.ts writes it to the database.
 */
import type { RoleKey, PracticeMode } from '../englishVoice/scenario';

export type SourceType = 'article' | 'video' | 'image' | 'quiz_bank';

export interface VideoSegment {
  /** Start of the fragment in seconds, taken from the chapter list the publisher put on the video. */
  start: number;
  label: string;
}

export interface CourseSource {
  key: string;
  title: string;
  /** null only for the platform's own quiz banks (internal material, nothing to link). */
  url: string | null;
  sourceType: SourceType;
  moduleSlug: string;
  /** What the source is useful for - our own words, never copied text. */
  note: string;
  /** Licence of an image or video, when the publisher states one. */
  licence?: string;
  segments?: VideoSegment[];
}

export interface AntiPattern {
  weak: string;
  strong: string;
  whyKa: string;
  whyEn: string;
}

export interface QuizQuestion {
  q: string;
  options: string[];
  /** 0-based index of the right option. */
  answer: number;
  whyKa: string;
  whyEn: string;
}

export interface CurriculumLesson {
  slug: string;
  titleKa: string;
  titleEn: string;
  kind?: 'LEARN' | 'PRACTICE' | 'PROJECT' | 'ASSESSMENT';
  goalKa: string;
  goalEn: string;
  outcomeKa: string;
  outcomeEn: string;
  /** Key phrases the learner says out loud: whole English sentences (they are the voice drill). */
  phrases: string[];
  antiPatterns: AntiPattern[];
  sources: string[];
  quiz: QuizQuestion[];
  /** Short open-answer exercise. */
  taskKa: string;
  taskEn: string;
  voice: { mode: PracticeMode; role: RoleKey };
}

export interface CurriculumModule {
  slug: string;
  titleKa: string;
  titleEn: string;
  summaryEn: string;
  lessons: CurriculumLesson[];
}
