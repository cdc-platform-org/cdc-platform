// What an AI action will take from each balance, in the server's order: the paid period's monthly credits
// first, the bought extra credits (never expire) after them (Backend aiCredits/creditService.ts spendCredits).
// Pure, so it can be tested without React: node --test src/components/aiCredits/__tests__/creditSpend.test.ts

export interface SpendBalances {
  metered: boolean;
  monthlyLeft: number;
  topupBalance: number;
}

export interface SpendPreview {
  fromMonthly: number;
  fromExtra: number;
  enough: boolean;
}

/** null when the user is not metered (admins, course access, trials: nothing is charged). */
export function previewSpend(status: SpendBalances | null, cost: number): SpendPreview | null {
  if (!status?.metered) return null;
  const fromMonthly = Math.min(cost, Math.max(0, status.monthlyLeft));
  const fromExtra = Math.min(cost - fromMonthly, Math.max(0, status.topupBalance));
  return { fromMonthly, fromExtra, enough: fromMonthly + fromExtra >= cost };
}
