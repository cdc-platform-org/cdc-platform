// Props shared by the four skill tabs of the Aia language teacher.
import type { LimitInfo, UsageSnapshot } from '../../services/liveAvatarService';

export interface SkillProps {
  /** Language Aia explains in (the learner's own; changeable any time). */
  source: string;
  /** Language being learned. */
  target: string;
  level: string;
  /** Azure Speech is configured on the server (voice playback / recording possible). */
  speechAvailable: boolean;
  /** A paid call returned the fresh usage snapshot. */
  onUsage: (usage: UsageSnapshot) => void;
  /** The API answered 429: a daily limit was hit. */
  onLimit: (info: LimitInfo) => void;
  /** An attempt was graded: the progress panel should reload. */
  onProgressChanged: () => void;
  /** Re-read today's usage (after a call that did not return it, e.g. speech). */
  refreshUsage: () => void;
}

/** "Georgian", "ქართული", ... — language names come from the browser, so a new language needs no UI text. */
export function languageName(code: string, uiLocale: string): string {
  try {
    return new Intl.DisplayNames([uiLocale], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
