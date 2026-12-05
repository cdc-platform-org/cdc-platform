/**
 * Selector resolver: turns a lesson Target (several strategies, ./lessons/types.ts) into one
 * on-screen element. Strategies are tried in order; inside each, only visible elements count.
 * Office re-renders its ribbon often, so callers re-resolve instead of caching elements
 * (see player.ts). Pure DOM — unit-tested in tests/resolver.test.ts with jsdom.
 */
import type { Target, TargetStrategy } from '../lessons/types';

export interface ResolveOptions {
  root?: ParentNode;
  /** Injectable for tests: jsdom has no layout, so every rect is 0x0 there. */
  isVisible?: (el: Element) => boolean;
}

export interface Resolved {
  el: HTMLElement;
  strategyIndex: number;
}

export function isVisibleDefault(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const style = getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.05;
}

const clean = (s: string | null | undefined) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Elements that carry a role implicitly, so roleText also finds a plain <button>. */
const IMPLICIT_ROLE: Record<string, string> = {
  button: 'button, input[type="button"], input[type="submit"]',
  link: 'a[href]',
  tab: '',
  menuitem: '',
  option: 'option',
  textbox: 'input:not([type]), input[type="text"], textarea',
  combobox: 'select',
};

// jsdom (tests) has no CSS.escape; the fallback covers the characters lesson ids can contain.
const esc = (s: string) => (typeof globalThis.CSS?.escape === 'function' ? CSS.escape(s) : s.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`));

function labels(v: { ka?: string; en: string }): string[] {
  return [v.en, v.ka].filter((x): x is string => !!x && !!x.trim()).map(clean);
}

function candidates(strategy: TargetStrategy, root: ParentNode): Element[] {
  switch (strategy.kind) {
    case 'automationId': {
      const v = esc(strategy.value);
      return Array.from(
        root.querySelectorAll(`[data-automation-id="${v}"], [data-unique-id="${v}"], [data-automationid="${v}"], #${v}`),
      );
    }
    case 'ariaLabel': {
      const want = labels(strategy.value);
      const all = Array.from(root.querySelectorAll('[aria-label]'));
      const exact = all.filter((e) => want.includes(clean(e.getAttribute('aria-label'))));
      if (exact.length) return exact;
      // Office often appends a hint: "AutoSum (Alt+=)" or "Bold, Ctrl+B".
      return all.filter((e) => {
        const a = clean(e.getAttribute('aria-label'));
        return want.some((w) => a.startsWith(`${w} (`) || a.startsWith(`${w},`));
      });
    }
    case 'roleText': {
      const want = labels(strategy.text);
      const role = esc(strategy.role);
      const implicit = IMPLICIT_ROLE[strategy.role];
      const sel = `[role="${role}"]${implicit ? `, ${implicit}` : ''}`;
      return Array.from(root.querySelectorAll(sel)).filter((e) => {
        const text = clean((e as HTMLElement).innerText ?? e.textContent);
        const aria = clean(e.getAttribute('aria-label'));
        return want.includes(text) || want.includes(aria);
      });
    }
    case 'css':
      try {
        return Array.from(root.querySelectorAll(strategy.value));
      } catch {
        return []; // a bad selector in a lesson must never break the player
      }
  }
}

export function resolveTarget(target: Target, opts: ResolveOptions = {}): Resolved | null {
  const root = opts.root ?? document;
  const visible = opts.isVisible ?? isVisibleDefault;
  for (let i = 0; i < target.strategies.length; i++) {
    const el = candidates(target.strategies[i], root).find(visible);
    if (el) return { el: el as HTMLElement, strategyIndex: i };
  }
  return null;
}

/**
 * Wait until the target resolves (DOM mutations + a slow poll for pure layout changes),
 * or give up after `timeoutMs` and resolve null — the player then shows the "not found" card.
 */
export function waitForTarget(target: Target, timeoutMs = 4000, opts: ResolveOptions = {}): { promise: Promise<Resolved | null>; cancel: () => void } {
  let done = false;
  let observer: MutationObserver | null = null;
  let poll: ReturnType<typeof setInterval> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finish: (r: Resolved | null) => void = () => {};
  const promise = new Promise<Resolved | null>((resolve) => {
    finish = (r) => {
      if (done) return;
      done = true;
      observer?.disconnect();
      clearInterval(poll);
      clearTimeout(timer);
      resolve(r);
    };
    const tryNow = () => {
      const r = resolveTarget(target, opts);
      if (r) finish(r);
    };
    tryNow();
    if (done) return;
    observer = new MutationObserver(tryNow);
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'class', 'style', 'hidden'] });
    poll = setInterval(tryNow, 300);
    timer = setTimeout(() => finish(null), timeoutMs);
  });
  return { promise, cancel: () => finish(null) };
}
