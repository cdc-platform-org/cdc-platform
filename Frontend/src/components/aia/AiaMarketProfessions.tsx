// Aia home page: the "professions the market asks for" block under the hero, for a visitor who does not know what to learn yet. A tap saves the
// profession as the goal (utils/aiaGoal.ts, the same place the hero's goal field writes to) and opens /skill-test, which starts the free
// diagnostic for that goal by itself. The block hides itself until the market-intelligence list has published professions.
import { useRouter } from 'next/router';
import MarketProfessions from '../market/MarketProfessions';
import { saveAiaGoal } from '../../utils/aiaGoal';

export default function AiaMarketProfessions() {
  const router = useRouter();
  const pick = (goal: string) => {
    saveAiaGoal(goal);
    void router.push('/skill-test');
  };
  return <MarketProfessions onPick={pick} className="mx-auto max-w-4xl px-4 py-10 sm:px-6" />;
}
