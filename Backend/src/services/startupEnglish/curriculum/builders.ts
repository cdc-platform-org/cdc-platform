/** Small constructors that keep the curriculum files short and readable (data only). */
import type { RoleKey } from '../../englishVoice/scenario';
import type { AntiPattern, CurriculumLesson, QuizQuestion } from '../types';

export const anti = (weak: string, strong: string, whyKa: string, whyEn: string): AntiPattern => ({ weak, strong, whyKa, whyEn });
export const quiz = (q: string, options: string[], answer: number, whyKa: string, whyEn: string): QuizQuestion => ({ q, options, answer, whyKa, whyEn });
export const drill = (role: RoleKey): CurriculumLesson['voice'] => ({ mode: 'DRILL', role });
export const roleplay = (role: RoleKey): CurriculumLesson['voice'] => ({ mode: 'ROLEPLAY', role });
