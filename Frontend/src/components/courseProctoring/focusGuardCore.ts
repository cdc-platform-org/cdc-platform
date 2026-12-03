/**
 * Focus Guard (individual AI-agent courses) - the pure browser-signal rules, no React and no network.
 * Exports: ScreenshotKeyEvent, isScreenshotShortcut, FocusEpisode, REPEAT_GAP_MS, watermarkLabel.
 *
 * A browser cannot truly block a screenshot or a second device; this layer detects what it can see
 * (leaving the page, screenshot keys, copy / paste) and the server keeps the log. It is deterrence plus an audit trail.
 */

export interface ScreenshotKeyEvent {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * PrintScreen (also with Alt), Win+Shift+S, Ctrl+Shift+S (browser / app screenshot tools) and macOS Cmd+Shift+3/4/5.
 * `code` is used for the digits because Shift changes `key` to "#", "$", "%".
 */
export function isScreenshotShortcut(e: ScreenshotKeyEvent): boolean {
  if (e.key === 'PrintScreen' || e.code === 'PrintScreen') return true;
  const s = e.key.toLowerCase() === 's' || e.code === 'KeyS';
  // Windows reports AltGr as Ctrl+Alt: AltGr+Shift+S types a letter on some layouts, so a chord with Alt is not the screenshot tool.
  if (e.shiftKey && s && (e.metaKey || e.ctrlKey) && !e.altKey) return true;
  return e.shiftKey && e.metaKey && ['Digit3', 'Digit4', 'Digit5'].includes(e.code);
}

/** The same kind of report twice inside this window is one incident (the server uses the same gap). */
export const REPEAT_GAP_MS = 1500;

/**
 * Leaving the page fires several events at once (blur, visibilitychange) and returning fires them again. One "episode" is
 * reported once: from the first sign of leaving until the page is focused and visible again.
 */
export class FocusEpisode {
  private away = false;

  /** true = report this one (first sign of leaving in this episode). */
  leave(): boolean {
    if (this.away) return false;
    this.away = true;
    return true;
  }

  /** The page is focused and visible again: the next leaving is a new episode. */
  back(): void {
    this.away = false;
  }

  get isAway(): boolean {
    return this.away;
  }
}

/** Text of the watermark: who is learning, short enough to repeat across the screen. */
export function watermarkLabel(user: { id?: string | null; email?: string | null } | null | undefined, now: Date): string {
  const who = user?.email || user?.id || '';
  const short = user?.id ? ` #${user.id.slice(0, 6)}` : '';
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${who}${user?.email ? short : ''} ${hh}:${mm}`.trim();
}
