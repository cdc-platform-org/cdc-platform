/**
 * Messages between the side panel, the background worker and the content scripts.
 * Background routes "play on page" to the right frame (Office editors often run inside an
 * iframe on *.officeapps.live.com), see background/index.ts.
 */
import type { Lang, LessonStep, OfficeApp } from '../lessons/types';
import type { ChatRequest, ChatResponse } from '../chat/types';

export interface PageContext {
  app: ChatRequest['app'];
  selectedCell: string | null;
  formulaBarText: string | null;
  visibleError: string | null;
}

export type Msg =
  /** content -> background: this frame is alive; `appFrame` = it hosts the Office editor UI */
  | { type: 'frameHello'; appFrame: boolean; app: OfficeApp | 'other' }
  /** side panel -> background -> content (one frame) */
  | { type: 'startLesson'; lessonId: string; lang: Lang; tabId?: number }
  | { type: 'playSteps'; steps: LessonStep[]; lang: Lang; tabId?: number }
  | { type: 'getContext'; tabId?: number }
  /** content -> background */
  | { type: 'openSidePanel' }
  | { type: 'playAudio'; url: string }
  /** content / side panel -> background (which holds the API token and does the fetch) */
  | { type: 'chat'; request: ChatRequest }
  | { type: 'rate'; logId: string; rating: 1 | -1 }
  /** connect content script (CDC website /office-tutor/connect only) -> background */
  | { type: 'connectToken'; token: string; apiBaseUrl: string }
  /** side panel -> background: forget the CDC sign-in on this browser */
  | { type: 'signOut' };

export type StartResult = { ok: true } | { ok: false; reason: 'noContentScript' | 'noTab' };
export type ChatResult = { ok: true; response: ChatResponse } | { ok: false; error: 'disabled' | 'limit' | 'auth' | 'network' };

export function send<T = unknown>(msg: Msg): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}
