/**
 * Pronunciation score in the browser, with no AI call: the target phrase against what speech recognition heard (or the learner typed).
 * Words are compared in order (longest common subsequence) with a one-letter tolerance for words of 5+ letters, because recognition
 * often drops or swaps a letter. Punctuation and capitals are ignored. Exports: scorePhrase.
 */
const words = (text: string): string[] => text.toLowerCase().replace(/[^a-z0-9'’\s-]/g, ' ').replace(/[’]/g, "'").split(/\s+/).filter(Boolean);

function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

const same = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && oneEditApart(a, b));

export interface PhraseScore {
  /** 0-100: share of the target words heard in the right order. */
  score: number;
  /** For each target word: was it heard? */
  marks: Array<{ word: string; ok: boolean }>;
}

// Recognisers write numbers as digits ("$12,000") while a phrase may spell them ("twelve thousand"): numbers are not scored either way.
const NUMBER_WORDS = /^(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|percent|dollars?|euros?)$/;
const isNumeric = (w: string) => /^[0-9][0-9.,]*$/.test(w) || NUMBER_WORDS.test(w);

export function scorePhrase(target: string, heard: string): PhraseScore {
  const t = target.split(/\s+/).filter(Boolean);
  const tn = t.map((w) => words(w)[0] ?? '');
  const neutral = tn.map((w) => !w || isNumeric(w));
  const h = words(heard).filter((w) => !isNumeric(w));
  // LCS table over (target words x heard words).
  const dp: number[][] = Array.from({ length: tn.length + 1 }, () => new Array<number>(h.length + 1).fill(0));
  for (let i = 1; i <= tn.length; i++) for (let j = 1; j <= h.length; j++) dp[i][j] = !neutral[i - 1] && same(tn[i - 1], h[j - 1]) ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  const ok = new Array<boolean>(tn.length).fill(false);
  for (let i = tn.length, j = h.length; i > 0 && j > 0;) {
    if (!neutral[i - 1] && same(tn[i - 1], h[j - 1]) && dp[i][j] === dp[i - 1][j - 1] + 1) { ok[i - 1] = true; i--; j--; }
    else if (dp[i - 1][j] >= dp[i][j - 1]) i--;
    else j--;
  }
  const counted = neutral.filter((n) => !n).length;
  const hit = ok.filter(Boolean).length;
  return { score: counted === 0 ? 100 : Math.round((hit / counted) * 100), marks: t.map((word, i) => ({ word, ok: neutral[i] || ok[i] })) };
}
