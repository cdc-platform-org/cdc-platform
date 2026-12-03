/**
 * The tutor's drawing surface on an Office page: one Shadow DOM host with the spotlight ring,
 * the animated hand pointer and a slot for cards / chat. All user-visible text is set with
 * textContent (never innerHTML) — lesson and chat text are data.
 * Styles: overlayStyles.ts. Card content: card.ts. Step logic: player.ts.
 */
import { createElement, Pointer, type IconNode } from 'lucide';
import { OVERLAY_CSS } from './overlayStyles';

type Attrs = Record<string, string | boolean | undefined | ((e: Event) => void)>;

/** Tiny element builder: h('button', {class: 'btn', onclick}, icon(X), 'Close'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Array<Node | string | null | false | undefined>): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== false && c !== undefined) el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  return el;
}

export function icon(node: IconNode): SVGElement {
  return createElement(node, { 'aria-hidden': 'true', 'stroke-width': '2' });
}

export interface Overlay {
  host: HTMLElement;
  layer: HTMLElement;
  /** Is this node part of the overlay? (wrong-click detection must ignore our own UI) */
  contains(node: EventTarget | null): boolean;
  spotlight(rect: DOMRect | null): void;
  hand(rect: DOMRect | null, opts?: { tap?: boolean }): void;
  destroy(): void;
}

let current: Overlay | null = null;

export function getOverlay(): Overlay {
  if (current && current.host.isConnected) return current;
  const host = h('div', { id: 'cdc-office-tutor-root' });
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = OVERLAY_CSS;
  const layer = h('div', { class: 'layer' });
  const spot = h('div', { class: 'spot' });
  const hand = h('div', { class: 'hand' }, h('div', { class: 'pulse' }), h('div', { class: 'glyph' }, icon(Pointer)));
  // First glide starts from the help button corner, not from the page's top-left.
  hand.style.transform = `translate(${window.innerWidth - 70}px, ${window.innerHeight - 70}px)`;
  layer.append(spot, hand);
  shadow.append(style, layer);
  document.documentElement.append(host);

  current = {
    host,
    layer,
    contains: (node) => node instanceof Node && (node === host || host.contains(node)),
    spotlight(rect) {
      if (!rect) return void spot.classList.remove('on');
      const pad = 6;
      Object.assign(spot.style, {
        left: `${rect.left - pad}px`,
        top: `${rect.top - pad}px`,
        width: `${rect.width + pad * 2}px`,
        height: `${rect.height + pad * 2}px`,
      });
      spot.classList.add('on');
    },
    hand(rect, opts = {}) {
      if (!rect) return void hand.classList.remove('on', 'tap');
      // The fingertip lands in the lower-right part of the target, so the button's own
      // label stays readable (the first version covered "AutoSum" with the hand).
      const x = Math.round(rect.left + Math.min(rect.width * 0.72, rect.width - 6));
      const y = Math.round(rect.top + Math.min(rect.height * 0.7, rect.height - 4));
      hand.style.transform = `translate(${x}px, ${y}px)`;
      hand.classList.add('on');
      hand.classList.toggle('tap', !!opts.tap);
    },
    destroy() {
      host.remove();
      current = null;
    },
  };
  return current;
}
