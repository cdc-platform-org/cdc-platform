/**
 * AI gateway — one tier's waiting room: priority FIFO queue, concurrency cap,
 * rolling budget and a tier-wide pause after a 429.
 * Exports: Ticket, TierLane.
 *
 * Callers `await lane.acquire(tokens, priority)` and get a Ticket once the
 * tier has a free slot, budget and is not paused; they must call
 * ticket.finish(actualTokens) when the request ends (success or failure).
 * Within one priority the queue is strict FIFO: a big request at the head is
 * not overtaken by smaller ones behind it, so nothing starves.
 */
import { RollingBudget } from './bucket';
import { GatewayErrorKind } from './errors';
import { GatewayPriority, PRIORITY_RANK, TierConfig } from './config';

export interface Ticket {
  queuedMs: number;
  finish(actualTokens?: number): void;
}

interface Waiter {
  rank: number;
  seq: number;
  tokens: number;
  enqueuedAt: number;
  resolve: (t: Ticket) => void;
}

const HOUR_MS = 3_600_000;

export class TierLane {
  readonly budget: RollingBudget;
  private queue: Waiter[] = [];
  private running = 0;
  private seq = 0;
  private timer: NodeJS.Timeout | null = null;
  private timerAt = 0;
  pausedUntil = 0;
  private rateLimitHits: number[] = [];
  lastError: { at: string; kind: GatewayErrorKind; message: string } | null = null;

  constructor(readonly config: TierConfig) {
    this.budget = new RollingBudget(config.tokensPerMinute, config.requestsPerMinute);
  }

  acquire(tokens: number, priority: GatewayPriority): Promise<Ticket> {
    return new Promise<Ticket>((resolve) => {
      this.queue.push({ rank: PRIORITY_RANK[priority], seq: this.seq++, tokens, enqueuedAt: Date.now(), resolve });
      this.pump();
    });
  }

  /** Holds the whole tier until `ms` from now (never shortens an existing pause). */
  pause(ms: number): void {
    this.pausedUntil = Math.max(this.pausedUntil, Date.now() + ms);
  }

  recordError(kind: GatewayErrorKind, message: string): void {
    this.lastError = { at: new Date().toISOString(), kind, message: message.slice(0, 300) };
    if (kind === 'RATE_LIMIT') this.rateLimitHits.push(Date.now());
  }

  rateLimitsLastHour(): number {
    const cutoff = Date.now() - HOUR_MS;
    this.rateLimitHits = this.rateLimitHits.filter((t) => t > cutoff);
    return this.rateLimitHits.length;
  }

  get queued(): number {
    return this.queue.length;
  }

  get active(): number {
    return this.running;
  }

  private next(): Waiter | undefined {
    let best: Waiter | undefined;
    for (const w of this.queue) if (!best || w.rank < best.rank || (w.rank === best.rank && w.seq < best.seq)) best = w;
    return best;
  }

  private wakeIn(ms: number): void {
    const at = Date.now() + ms;
    if (this.timer && this.timerAt <= at) return;
    if (this.timer) clearTimeout(this.timer);
    this.timerAt = at;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pump();
    }, ms);
    this.timer.unref?.();
  }

  private pump(): void {
    while (this.running < this.config.concurrency && this.queue.length) {
      const now = Date.now();
      if (this.pausedUntil > now) return this.wakeIn(this.pausedUntil - now);
      const w = this.next()!;
      const wait = this.budget.waitMs(w.tokens);
      if (wait > 0) return this.wakeIn(wait);
      this.queue.splice(this.queue.indexOf(w), 1);
      this.running += 1;
      const reservation = this.budget.reserve(w.tokens);
      let done = false;
      w.resolve({
        queuedMs: now - w.enqueuedAt,
        finish: (actualTokens?: number) => {
          if (done) return;
          done = true;
          if (actualTokens !== undefined) this.budget.reconcile(reservation, actualTokens);
          this.running -= 1;
          this.pump();
        },
      });
    }
  }
}
