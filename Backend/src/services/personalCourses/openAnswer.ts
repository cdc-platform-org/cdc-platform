/**
 * Personal courses - checking an answer to an open-ended lesson question WITHOUT an AI call.
 * Exports: OpenAnswerCheck, checkOpenAnswerText.
 *
 * The lesson stores, per open question, a sample answer and the 1-5 points a good answer covers (types.ts). The check
 * compares word stems (knowledgeBase/textTerms.ts, the same stemming the knowledge search uses, so Georgian endings
 * match): a point counts as covered when at least half of its meaningful words (at least one) appear in the answer.
 * It is a hint for self-study, never a grade: nothing is stored and the learner always sees the sample answer.
 */
import { stemSet } from '../knowledgeBase/textTerms';

export interface OpenAnswerCheck {
  sampleAnswer: string;
  points: { text: string; covered: boolean }[];
  coveredCount: number;
}

export function checkOpenAnswerText(answer: string, question: { sampleAnswer: string; keyPoints: string[] }): OpenAnswerCheck {
  const said = stemSet(answer);
  const points = question.keyPoints.map((text) => {
    const words = [...stemSet(text)];
    const hits = words.filter((word) => said.has(word)).length;
    return { text, covered: words.length > 0 && hits >= Math.max(1, Math.ceil(words.length / 2)) };
  });
  return { sampleAnswer: question.sampleAnswer, points, coveredCount: points.filter((p) => p.covered).length };
}
