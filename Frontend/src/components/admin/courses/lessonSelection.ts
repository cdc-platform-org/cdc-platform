/**
 * What to generate for one lesson: the formats and the practical assignment types, how the syllabus picks
 * them, and what ticking a box changes. The type matching mirrors
 * Backend/src/services/learning/lessonAssessment.ts (which Aia and the server use): change both together.
 */
import type { LessonContentFormat, PracticalType } from '../../../services/courseService';

export interface LessonSelection {
  formats: LessonContentFormat[];
  assignmentTypes: PracticalType[];
}

type Option<K> = { key: K; label: string; hint: string };

export const FORMAT_OPTIONS: Option<LessonContentFormat>[] = [
  { key: 'video', label: 'Video', hint: 'Slides + narrated video' },
  { key: 'slides', label: 'Slides', hint: 'Slide deck & visual cards' },
  { key: 'audioDrill', label: 'Audio Drill', hint: 'Listening & speaking drill' },
  { key: 'practice', label: 'Practice', hint: 'Practical assignments of the types below' },
  { key: 'quiz', label: 'Test / Knowledge Check', hint: 'Always on: multiple-choice + short-answer' },
];

export const ASSIGNMENT_OPTIONS: Option<PracticalType>[] = [
  { key: 'roleplay', label: 'Roleplay', hint: 'Pitch / investor Q&A / negotiation scenario' },
  { key: 'writing', label: 'Writing', hint: 'Email / cold outreach / one-pager draft' },
  { key: 'caseStudy', label: 'Case study', hint: 'Metrics / burn rate / runway calculation' },
  { key: 'audioTask', label: 'Audio task', hint: 'Recorded speaking / pronunciation response' },
];

const OUTREACH = /\b(outreach|cold (e-?mail|call|message))\b/i;
const DRAFTING = /\b(e-?mails?|one-?pager|copywriting|proposal)\b|მეილ|ელფოსტ|წერილ|შეთავაზებ/i;
const ANALYTICAL = /\b(metrics?|burn rate|runway|unit economics|valuation|financ\w*|kpis?|roi|mrr|arr|cac|ltv|budget\w*)\b|მეტრიკ|ბიუჯეტ|ფინანს|შემოსავ|ხარჯ/i;
const SPEAKING = /\b(pitch\w*|storytelling|q&a|presentations?|speaking|pronunciation)\b|ფიჩ|სთორითელინგ|პრეზენტაცი|საუბარ|გამოთქმ/i;
const DIALOGUE = /\b(negotiat\w*|interview\w*|networking|role-?play)\b|მოლაპარაკ|გასაუბრებ|ინტერვიუ/i;
// Which extra format suits the lesson: a listening drill for spoken skills, a slide deck for numbers and models.
const DRILL = /\b(pitch\w*|storytelling|q&a|qa|interview\w*|negotiat\w*|outreach|networking|role-?play|presentations?|speaking|pronunciation)\b|ფიჩ|სთორითელინგ|კითხვ|პრეზენტაცი|საუბარ|მოლაპარაკ/i;
const DECK = /\b(metrics?|burn rate|runway|unit economics|valuation|models?|frameworks?|analysis|analytics|kpis?|roi|finance)\b|მეტრიკ|ბიუჯეტ|ანალიზ|ფინანს|მოდელ/i;

interface SyllabusLine {
  title: string;
  titleEn?: string | null;
  assignmentPrompt?: string | null;
}

// Titles and the assignment only: long notes mention "model" or "pitch" almost everywhere.
const syllabusText = (lesson: SyllabusLine) => [lesson.title, lesson.titleEn, lesson.assignmentPrompt].filter(Boolean).join(' ');

export function inferAssignmentTypes(lesson: SyllabusLine): PracticalType[] {
  const text = syllabusText(lesson);
  const found: PracticalType[] = [];
  if (OUTREACH.test(text)) found.push('writing', 'roleplay');
  if (DRAFTING.test(text)) found.push('writing');
  if (ANALYTICAL.test(text)) found.push('caseStudy');
  if (SPEAKING.test(text)) found.push('roleplay', 'audioTask');
  if (DIALOGUE.test(text)) found.push('roleplay');
  const unique = Array.from(new Set(found)).slice(0, 2);
  return unique.length ? unique : ['writing'];
}

/** Every lesson gets a test and practical work; the syllabus adds video / slides / audio drill. */
export function inferFormatsFromSyllabus(lesson: SyllabusLine): LessonContentFormat[] {
  const text = syllabusText(lesson);
  const media: LessonContentFormat[] = DRILL.test(text)
    ? ['video', 'audioDrill']
    : DECK.test(text)
      ? ['slides', 'video']
      : ['video', 'slides'];
  return [...media, 'practice', 'quiz'];
}

export const autoSelection = (lesson: SyllabusLine): LessonSelection => ({
  formats: inferFormatsFromSyllabus(lesson),
  assignmentTypes: inferAssignmentTypes(lesson),
});

/** The test stays on. `practice` is on exactly while at least one assignment type is. */
export function toggleFormat(selection: LessonSelection, key: LessonContentFormat, lesson: SyllabusLine): LessonSelection {
  if (key === 'quiz') return selection;
  const on = selection.formats.includes(key);
  const formats = on ? selection.formats.filter((f) => f !== key) : [...selection.formats, key];
  const assignmentTypes = key === 'practice' && !on && !selection.assignmentTypes.length ? inferAssignmentTypes(lesson) : selection.assignmentTypes;
  return { formats, assignmentTypes: key === 'practice' && on ? [] : assignmentTypes };
}

export function toggleAssignmentType(selection: LessonSelection, key: PracticalType): LessonSelection {
  const assignmentTypes = selection.assignmentTypes.includes(key)
    ? selection.assignmentTypes.filter((t) => t !== key)
    : [...selection.assignmentTypes, key];
  const formats = selection.formats.filter((f) => f !== 'practice');
  return { formats: assignmentTypes.length ? [...formats, 'practice'] : formats, assignmentTypes };
}
