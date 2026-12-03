/**
 * Which studio tabs (Design Studio, Code / SQL Studio) a course's player shows.
 * Course.learnTools: ["auto"] (default) infers from category / title / skills; an explicit list
 * ("design", "code"; empty = none) wins. A business-English course thus shows neither studio.
 */
import type { Course } from '../types/lms';

export type LearnTool = 'design' | 'code';

const DESIGN = /design|დიზაინ|photoshop|illustrator|figma|graphic|გრაფიკ|ილუსტრ|canva|კანვა/i;
const CODE = /\bcode\b|coding|program|developer|software|\bsql\b|database|javascript|python|\bhtml\b|\bcss\b|web ?dev|კოდ|პროგრამ|ვებ ?(დეველ|პროგ)|მონაცემთა ბაზ|დეველოპ/i;

export function resolveLearnTools(course: Pick<Course, 'learnTools' | 'category' | 'title' | 'skillsTaught'>): LearnTool[] {
  const configured = course.learnTools && course.learnTools.length >= 0 ? course.learnTools : ['auto'];
  if (!configured.includes('auto')) return configured.filter((t): t is LearnTool => t === 'design' || t === 'code');
  const haystack = `${course.category ?? ''} ${course.title ?? ''} ${(course.skillsTaught ?? []).join(' ')}`;
  const tools: LearnTool[] = [];
  if (DESIGN.test(haystack)) tools.push('design');
  if (CODE.test(haystack)) tools.push('code');
  return tools;
}
