/**
 * Lesson player: walks a list of LessonSteps on the live Office page.
 * Per step: resolve the target (resolver.ts, ~4 s budget) -> spotlight + gliding hand + card
 * (overlay.ts, card.ts) -> wait for the advance condition (click on the target, an element
 * appearing, or the formula bar matching) -> next step. Wrong clicks only get a gentle hint;
 * nothing is ever blocked (the overlay has pointer-events: none outside the card).
 * The pure transition table is `reduce` (tested in tests/player.test.ts).
 */
import type { Lang, LessonStep } from '../lessons/types';
import { tr } from '../shared/i18n';
import { normalizeFormula } from '../practice/checker';
import { readFormulaBar } from '../practice/excelDom';
import { placeCard, renderCard } from './card';
import { getOverlay } from './overlay';
import { resolveTarget, waitForTarget } from './resolver';

export type PlayerStatus = 'resolving' | 'showing' | 'notFound' | 'done' | 'closed';
export interface PlayerState {
  index: number;
  total: number;
  status: PlayerStatus;
}
export type PlayerEvent = 'found' | 'notFound' | 'advance' | 'next' | 'skip' | 'back' | 'close';

/** Pure step-machine: what happens to the position for each event. */
export function reduce(s: PlayerState, e: PlayerEvent): PlayerState {
  if (s.status === 'done' || s.status === 'closed') return s;
  switch (e) {
    case 'found':
      return s.status === 'resolving' ? { ...s, status: 'showing' } : s;
    case 'notFound':
      return s.status === 'resolving' ? { ...s, status: 'notFound' } : s;
    case 'advance':
    case 'next':
    case 'skip':
      return s.index + 1 >= s.total ? { ...s, status: 'done' } : { ...s, index: s.index + 1, status: 'resolving' };
    case 'back':
      return s.index > 0 ? { ...s, index: s.index - 1, status: 'resolving' } : s;
    case 'close':
      return { ...s, status: 'closed' };
  }
}

export interface PlayerOptions {
  steps: LessonStep[];
  lang: Lang;
  voice: boolean;
  onAudio?: (url: string) => void;
  /** completed = the learner reached the end (not closed). */
  onFinish?: (completed: boolean) => void;
  findTimeoutMs?: number;
}

export class Player {
  private state: PlayerState;
  private el: HTMLElement | null = null;
  private card: HTMLElement | null = null;
  private hint: string | null = null;
  private cleanups: Array<() => void> = [];
  private globalCleanups: Array<() => void> = [];
  private raf = 0;

  constructor(private opts: PlayerOptions) {
    this.state = { index: 0, total: opts.steps.length, status: 'resolving' };
  }

  start(): void {
    const reposition = () => {
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(() => this.layout());
    };
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    // Office re-renders the ribbon without scroll/resize events; a slow tick keeps us attached.
    const tick = setInterval(reposition, 600);
    this.globalCleanups.push(() => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
      clearInterval(tick);
    });
    void this.enter();
  }

  stop(): void {
    this.dispatch('close');
  }

  private get step(): LessonStep {
    return this.opts.steps[this.state.index];
  }

  private dispatch(e: PlayerEvent): void {
    const prev = this.state;
    this.state = reduce(prev, e);
    if (this.state.status === 'done' || this.state.status === 'closed') return this.finish(this.state.status === 'done');
    if (this.state.index !== prev.index || (this.state.status === 'resolving' && prev.status !== 'resolving')) void this.enter();
    else this.render();
  }

  private clearStep(): void {
    this.cleanups.forEach((f) => f());
    this.cleanups = [];
    this.el = null;
    this.hint = null;
  }

  private async enter(): Promise<void> {
    this.clearStep();
    const index = this.state.index;
    const step = this.step;
    if (!step.target) {
      this.state = { ...this.state, status: 'showing' };
      this.render();
      this.watchAdvance();
      return;
    }
    this.render(); // card with the step text while we look
    const wait = waitForTarget(step.target, this.opts.findTimeoutMs ?? 4000);
    this.cleanups.push(wait.cancel);
    const found = await wait.promise;
    if (this.state.index !== index || this.state.status !== 'resolving') return; // moved on meanwhile
    this.el = found?.el ?? null;
    this.dispatch(found ? 'found' : 'notFound');
    if (found) this.watchAdvance();
  }

  private watchAdvance(): void {
    const step = this.step;
    const a = step.advanceOn;
    const ov = getOverlay();
    // Clicks are watched at pointerdown in capture phase: Office often re-renders the button
    // on mousedown, so by "click" time the original node may be gone. The rect test covers that.
    const onDown = (e: PointerEvent) => {
      if (ov.contains(e.target)) return;
      if (a.type !== 'click' || !step.target) return;
      const el = this.el && this.el.isConnected ? this.el : resolveTarget(step.target)?.el ?? null;
      const r = el?.getBoundingClientRect();
      const inside = !!el && ((e.target instanceof Node && el.contains(e.target)) || (!!r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom));
      if (inside) {
        // Let Office handle the click first; a double pointerdown must not skip two steps.
        const idx = this.state.index;
        setTimeout(() => {
          if (this.state.index === idx && this.state.status === 'showing') this.dispatch('advance');
        }, 250);
      }
      else if (this.state.status === 'showing') {
        this.hint = tr('wrongClick', this.opts.lang);
        this.render(true);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    this.cleanups.push(() => window.removeEventListener('pointerdown', onDown, true));

    if (a.type === 'elementVisible' || a.type === 'formulaBarMatches') {
      let re: RegExp | null = null;
      if (a.type === 'formulaBarMatches') {
        try {
          re = new RegExp(a.regex);
        } catch {
          re = null;
        }
      }
      const poll = setInterval(() => {
        const met =
          a.type === 'elementVisible'
            ? !!resolveTarget(a.target)
            : (() => {
                const bar = readFormulaBar();
                return !!re && bar !== null && re.test(normalizeFormula(bar));
              })();
        if (met) this.dispatch('advance');
      }, 400);
      this.cleanups.push(() => clearInterval(poll));
    }
  }

  private render(shake = false): void {
    const ov = getOverlay();
    const step = this.step;
    const audio = step.audio?.[this.opts.lang];
    const card = renderCard(
      {
        step,
        index: this.state.index,
        total: this.state.total,
        lang: this.opts.lang,
        notFound: this.state.status === 'notFound',
        hint: this.hint,
        showVoice: this.opts.voice && !!audio,
      },
      {
        onBack: this.state.index > 0 ? () => this.dispatch('back') : undefined,
        onSkip: () => this.dispatch('skip'),
        onNext: () => this.dispatch('next'),
        onVoice: audio ? () => this.opts.onAudio?.(audio) : undefined,
        onClose: () => this.dispatch('close'),
      },
    );
    if (this.card) this.card.replaceWith(card);
    else ov.layer.append(card);
    this.card = card;
    if (shake) {
      card.classList.add('shake');
      setTimeout(() => card.classList.remove('shake'), 450);
    }
    this.layout();
  }

  /** Re-measure: re-resolve a target Office replaced, then move spotlight, hand and card. */
  private layout(): void {
    const ov = getOverlay();
    const step = this.step;
    if (this.state.status === 'showing' && step?.target && (!this.el || !this.el.isConnected)) {
      this.el = resolveTarget(step.target)?.el ?? null;
    }
    const rect = this.state.status === 'showing' && this.el ? this.el.getBoundingClientRect() : null;
    ov.spotlight(rect);
    ov.hand(rect, { tap: !!rect });
    if (this.card) placeCard(this.card, rect);
  }

  private finish(completed: boolean): void {
    this.clearStep();
    this.globalCleanups.forEach((f) => f());
    this.globalCleanups = [];
    cancelAnimationFrame(this.raf);
    const ov = getOverlay();
    ov.spotlight(null);
    ov.hand(null);
    this.card?.remove();
    this.card = null;
    this.opts.onFinish?.(completed);
  }
}
