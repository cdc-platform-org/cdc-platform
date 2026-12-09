/** The seven modules of the flagship Startup English course, in teaching order. */
import type { CurriculumModule } from '../types';
import { HOOK_MODULE, PROBLEM_MODULE } from './hookAndProblem';
import { MARKET_MODULE, MODEL_MODULE } from './marketAndModel';
import { DEMO_MODULE, QA_MODULE, FULL_PITCH_MODULE } from './demoQaPitch';

export const CURRICULUM: CurriculumModule[] = [HOOK_MODULE, PROBLEM_MODULE, MARKET_MODULE, MODEL_MODULE, DEMO_MODULE, QA_MODULE, FULL_PITCH_MODULE];
