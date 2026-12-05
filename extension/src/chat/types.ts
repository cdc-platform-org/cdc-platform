/**
 * Help-chat contract, shared with the backend route POST /api/office-tutor/chat
 * (Backend/src/routes/officeTutor.ts, Backend/src/schemas/officeTutorSchemas.ts).
 */
import type { Lang, LessonStep } from '../lessons/types';

export interface ChatRequest {
  app: 'excel' | 'word' | 'powerpoint' | 'other';
  lang: Lang;
  question: string;
  selectedCell?: string | null;
  formulaBarText?: string | null;
  visibleError?: string | null;
}

export interface ChatResponse {
  answer: string;
  /** "Show me": steps in the lesson step format, played by the same guidance engine. */
  showMe?: LessonStep[];
  /** true when answered by the built-in mock (no backend configured). */
  mock?: boolean;
  /** Official documentation the answer used (Microsoft Learn, CC BY 4.0). */
  sources?: Array<{ title: string; url: string }>;
  /** A lesson of this extension that teaches exactly this. */
  lessonId?: string;
  /** Server log id: needed to rate the answer (thumbs up/down). */
  logId?: string;
}
