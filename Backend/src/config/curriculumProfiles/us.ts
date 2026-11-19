/**
 * United States. Sources: Common Core State Standards for ELA (Writing W.1 argument,
 * W.2 informative, W.9 draw evidence from literary texts)
 * https://www.thecorestandards.org/ELA-Literacy/W/ and College Board AP English
 * Literature free-response (literary analysis, scored 0–6). Letter grades A–F with
 * percentage bands are school/district practice (guidance).
 */
import type { CurriculumProfile } from './types';

export const US: CurriculumProfile = {
  id: 'US',
  name: 'United States',
  language: 'en',
  subject: 'English Language Arts',
  gradeBands: [
    { id: 'elementary', label: 'Elementary (K–5)', words: { min: 100, max: 250 } },
    { id: 'middle', label: 'Middle school (6–8)', words: { min: 250, max: 500 } },
    { id: 'high', label: 'High school (9–12)', words: { min: 500, max: 1000 } },
  ],
  scale: { label: 'Letter grades A–F', min: 0, max: 100, pass: 60, higherIsBetter: true, letters: ['A', 'B', 'C', 'D', 'F'], note: 'Letter grades A (90–100), B (80–89), C (70–79), D (60–69), F (below 60) are common; districts vary.' },
  genres: [
    { id: 'argumentative', label: 'Argumentative essay' },
    { id: 'analysis', label: 'Literary analysis essay' },
    { id: 'comparative', label: 'Compare-and-contrast essay' },
    { id: 'informative', label: 'Informative / explanatory essay' },
    { id: 'composition', label: 'Narrative' },
  ],
  exams: ['State ELA assessments (argument and literary analysis writing).', 'AP English Literature and Composition: literary analysis essays (0–6 rubric).'],
  criteria: [
    { id: 'content', label: 'Thesis and understanding of the text', weight: 30, descriptor: 'A clear, defensible thesis that answers the prompt and shows accurate understanding of the work(s).' },
    { id: 'argument', label: 'Evidence and commentary', weight: 30, descriptor: 'Relevant, accurately quoted textual evidence with commentary that explains how it supports the claim.' },
    { id: 'structure', label: 'Organization', weight: 20, descriptor: 'Introduction, body paragraphs with topic sentences and transitions, and a conclusion that extends the thesis.' },
    { id: 'language', label: 'Language and conventions', weight: 20, descriptor: 'Precise word choice, varied sentences and correct grammar, spelling and punctuation.' },
  ],
  conventions: ['Summary without analysis earns little credit.', 'Cite quotations with quotation marks and, where relevant, page or line numbers.'],
};
