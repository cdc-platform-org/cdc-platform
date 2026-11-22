/**
 * United Kingdom (England). Sources: Ofqual / DfE GCSE 9 to 1 grading (4 = standard
 * pass, 5 = strong pass) https://www.gov.uk/government/news/gcse-9-to-1-grades-a-brief-guide-for-parents ;
 * GCSE English Literature assessment objectives AO1–AO4 (e.g. AQA 8702), including
 * comparing poems. A-level grades A*–E.
 */
import type { CurriculumProfile } from './types';

export const GB: CurriculumProfile = {
  id: 'GB',
  name: 'United Kingdom',
  language: 'en',
  subject: 'English Literature',
  gradeBands: [
    { id: 'ks2', label: 'Key Stage 2 (Years 3–6)', words: { min: 150, max: 300 } },
    { id: 'ks3', label: 'Key Stage 3 (Years 7–9)', words: { min: 300, max: 600 } },
    { id: 'ks4', label: 'Key Stage 4 / GCSE (Years 10–11)', words: { min: 500, max: 900 } },
    { id: 'ks5', label: 'Key Stage 5 / A-level (Years 12–13)', words: { min: 900, max: 1500 } },
  ],
  scale: { label: 'GCSE grades 9–1', min: 1, max: 9, pass: 4, higherIsBetter: true, note: 'GCSE 9 is the top grade, 4 a standard pass and 5 a strong pass; A-level uses A*–E.' },
  genres: [
    { id: 'analysis', label: 'Literary analysis (extract and whole text)' },
    { id: 'comparative', label: 'Comparative essay (e.g. two poems)' },
    { id: 'argumentative', label: 'Discursive / argumentative essay' },
    { id: 'composition', label: 'Creative writing' },
  ],
  exams: ['GCSE English Literature: analysis and comparison essays (AO1–AO4).', 'A-level English Literature: comparative and critical essays.'],
  criteria: [
    { id: 'content', label: 'AO1 Response to the text', weight: 30, descriptor: 'An informed, critical personal response with apt references and quotations.' },
    { id: 'argument', label: 'AO2 Language, form and structure', weight: 30, descriptor: 'Analyses how the writer’s methods create meaning, using subject terminology.' },
    { id: 'structure', label: 'AO3 Context and organisation', weight: 25, descriptor: 'Relates the text to its contexts and sustains a coherent, well-structured argument.' },
    { id: 'language', label: 'AO4 Spelling, punctuation and grammar', weight: 15, descriptor: 'Accurate spelling and punctuation, effective vocabulary and sentence structures.' },
  ],
  conventions: ['Use British spelling.', 'In comparison tasks, compare throughout rather than writing two separate halves.'],
};
