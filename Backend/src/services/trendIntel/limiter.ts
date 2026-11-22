/**
 * Trend intelligence — tiny rate limiter for external APIs: at most N calls
 * per second plus a daily cap (Etsy Open API v3: 5 QPS, 5,000/day default).
 * Exports: ApiLimiter, DailyCapReached.
 *
 * Calls are spaced at least 1000/qps ms apart (serialised). Once the daily
 * cap for the current UTC day is used, take() throws DailyCapReached so the
 * caller can stop collecting and still write a brief from what it has.
 */
export class DailyCapReached extends Error {
  constructor(label: string) {
    super(`${label}: daily API cap reached`);
    this.name = 'DailyCapReached';
  }
}

export class ApiLimiter {
  private nextAt = 0;
  private day = '';
  private used = 0;
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly label: string,
    private readonly qps: number,
    private readonly dailyCap: number,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
  ) {}

  usedToday(): number {
    return this.day === new Date(this.now()).toISOString().slice(0, 10) ? this.used : 0;
  }

  /** Resolves when one call may be made. */
  take(): Promise<void> {
    const turn = this.chain.then(async () => {
      const today = new Date(this.now()).toISOString().slice(0, 10);
      if (today !== this.day) {
        this.day = today;
        this.used = 0;
      }
      if (this.used >= this.dailyCap) throw new DailyCapReached(this.label);
      const wait = this.nextAt - this.now();
      if (wait > 0) await this.sleep(wait);
      this.nextAt = Math.max(this.now(), this.nextAt) + Math.ceil(1000 / this.qps);
      this.used += 1;
    });
    this.chain = turn.catch(() => undefined);
    return turn;
  }
}
