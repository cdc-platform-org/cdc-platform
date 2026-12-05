/**
 * Keyboard shortcuts of the Audio Studio (Space, arrows, Home, L, T, Delete, Ctrl+Z, +/-). One window listener is
 * registered once and always reads the latest actions, so playback ticks do not re-attach it. Not here: what the
 * actions do (hooks/useAudioStudio.ts) or the hint text (locale `transport.hotkeys`).
 */
import { useEffect, useRef } from 'react';
import { NUDGE_FINE_SEC, NUDGE_SEC } from '../engine/types';

export interface ShortcutActions {
  /** Shortcuts do nothing until a file is open, or while an export renders. */
  enabled: boolean;
  loop: boolean;
  togglePlay: () => Promise<void> | void;
  nudge: (deltaSec: number) => void;
  seek: (sec: number) => void;
  setLoop: (on: boolean) => void;
  cut: () => void;
  trim: () => void;
  undo: () => void;
  redo: () => void;
  zoom: (direction: 1 | -1) => void;
}

/**
 * Shortcuts must not steal keys from fields, and must not replace the native Space / Enter of a button the user reached
 * with the KEYBOARD. A button left focused by a mouse click does not count: after clicking a tab, Space should still
 * play (`:focus-visible` cannot tell us: browsers set it on the very keydown we are handling). A slider keeps only the
 * keys it moves with (arrows, Home / End, Page Up / Down): Space, Ctrl+Z, L, T and Delete still work right after a drag.
 */
const RANGE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
function isTypingTarget(target: EventTarget | null, key: string, focusedByPointer: boolean): boolean {
  const el = target as HTMLElement | null;
  if (!el?.tagName) return false;
  if (el.isContentEditable || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    if (type === 'range') return RANGE_KEYS.has(key);
    if (type === 'checkbox' || type === 'radio') return key === ' ' && !focusedByPointer;
    return true;
  }
  if (key === ' ' && (el.tagName === 'BUTTON' || el.tagName === 'A')) return !focusedByPointer;
  return false;
}

export function useStudioShortcuts(actions: ShortcutActions): void {
  const latest = useRef(actions);
  useEffect(() => { latest.current = actions; });
  // True while the focused element got focus from a mouse/touch click rather than from Tab (see isTypingTarget).
  const pointerFocus = useRef(false);

  useEffect(() => {
    const onPointer = () => { pointerFocus.current = true; };
    const onTab = (event: KeyboardEvent) => { if (event.key === 'Tab') pointerFocus.current = false; };
    const onKey = (event: KeyboardEvent) => {
      const a = latest.current;
      if (!a.enabled || event.altKey || isTypingTarget(event.target, event.key, pointerFocus.current)) return;
      const mod = event.ctrlKey || event.metaKey;
      // Letter shortcuts follow the physical key, so they also work on the Georgian (or any non-Latin) keyboard layout.
      const key = /^Key[A-Z]$/.test(event.code) ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
      if (mod && key === 'z') { event.preventDefault(); if (event.shiftKey) a.redo(); else a.undo(); return; }
      if (mod && key === 'y') { event.preventDefault(); a.redo(); return; }
      if (mod) return;
      // Holding a key must not flip play / pause or the loop thirty times a second (arrows may repeat to scrub).
      if (event.repeat && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') { if (event.key === ' ') event.preventDefault(); return; }
      if (event.key === ' ') {
        event.preventDefault();
        // Firefox clicks a focused button on the Space KEYUP even after preventDefault; blurring it avoids a second toggle.
        if (event.target instanceof HTMLButtonElement) event.target.blur();
        void a.togglePlay();
      } else if (event.key === 'ArrowLeft') { event.preventDefault(); a.nudge(event.shiftKey ? -NUDGE_FINE_SEC : -NUDGE_SEC); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); a.nudge(event.shiftKey ? NUDGE_FINE_SEC : NUDGE_SEC); }
      else if (event.key === 'Home') { event.preventDefault(); a.seek(0); }
      else if (key === 'l') a.setLoop(!a.loop);
      else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); a.cut(); }
      else if (key === 't') a.trim();
      else if (event.key === '+' || event.key === '=') a.zoom(1);
      else if (event.key === '-') a.zoom(-1);
    };
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onTab, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onTab, true);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
}
