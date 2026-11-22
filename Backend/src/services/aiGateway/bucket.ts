/**
 * AI gateway — rolling 60-second token/request budget for one tier.
 * Exports: WINDOW_MS, RollingBudget.
 *
 * Every admitted request leaves an entry (time, tokens). A request fits when
 * the entries of the last 60 s plus its own estimate stay within both the
 * token and the request budget. After the call the estimate is replaced by
 * the real usage Azure reported (reconcile).
 */
export const WINDOW_MS = 60_000;

interface Entry {
  id: number;
  at: number;
  tokens: number;
}

export class RollingBudget {
  private entries: Entry[] = [];
  private nextId = 1;

  constructor(
    readonly tokensPerMinute: number,
    readonly requestsPerMinute: number,
    private readonly now: () => number = Date.now
  ) {}

  private prune(): void {
    const cutoff = this.now() - WINDOW_MS;
    while (this.entries.length && this.entries[0].at <= cutoff) this.entries.shift();
  }

  usedTokens(): number {
    this.prune();
    return this.entries.reduce((sum, e) => sum + e.tokens, 0);
  }

  usedRequests(): number {
    this.prune();
    return this.entries.length;
  }

  /**
   * 0 when a request of `tokens` can go now, otherwise the ms until enough
   * old entries leave the window. A single request larger than the whole
   * token budget is let through once the window is empty, so it cannot
   * block forever.
   */
  waitMs(tokens: number): number {
    const now = this.now();
    let usedTokens = this.usedTokens();
    let usedRequests = this.entries.length;
    const fits = () => (usedTokens + tokens <= this.tokensPerMinute || usedRequests === 0) && usedRequests + 1 <= this.requestsPerMinute;
    if (fits()) return 0;
    for (const e of this.entries) {
      usedTokens -= e.tokens;
      usedRequests -= 1;
      if (fits()) return Math.max(1, e.at + WINDOW_MS - now);
    }
    return 1;
  }

  reserve(tokens: number): number {
    const id = this.nextId++;
    this.entries.push({ id, at: this.now(), tokens });
    return id;
  }

  reconcile(id: number, actualTokens: number): void {
    const e = this.entries.find((x) => x.id === id);
    if (e) e.tokens = Math.max(0, actualTokens);
  }
}
