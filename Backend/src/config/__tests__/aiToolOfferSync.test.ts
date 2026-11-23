// Guards the frontend copy of the AI-tool trial length and IMIAKO price
// (Frontend/src/config/aiToolOffer.ts) against drifting from the values the
// backend actually enforces. Reads the frontend file as text, so no frontend
// build or import path is needed.
import fs from 'fs';
import path from 'path';
import { AI_TOOL_TRIAL_DAYS } from '../aiToolTrials';
import { AI_TOOL_MONTHLY_PRICE_MINOR } from '../aiToolSubscriptions';
import { TUTOR_SUBSCRIPTION_PERIOD_DAYS } from '../../services/educator/englishTutorSubscriptionService';

const frontendConfig = path.resolve(__dirname, '../../../../Frontend/src/config/aiToolOffer.ts');

function frontendConst(name: string): number {
  const match = fs.readFileSync(frontendConfig, 'utf8').match(new RegExp(`export const ${name} = (\\d+);`));
  if (!match) throw new Error(`${name} not found in ${frontendConfig}`);
  return Number(match[1]);
}

describe('frontend AI-tool offer config matches the backend', () => {
  it('trial days', () => expect(frontendConst('AI_TOOL_TRIAL_DAYS')).toBe(AI_TOOL_TRIAL_DAYS));
  it('IMIAKO monthly price', () => expect(frontendConst('IMIAKO_PRICE_MINOR')).toBe(AI_TOOL_MONTHLY_PRICE_MINOR));
  it('IMIAKO access period', () => expect(frontendConst('IMIAKO_ACCESS_PERIOD_DAYS')).toBe(TUTOR_SUBSCRIPTION_PERIOD_DAYS));
});
