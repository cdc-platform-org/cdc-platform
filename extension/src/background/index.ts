/**
 * Background service worker (MV3).
 * - Remembers which frame of each tab hosts the Office editor (content 'frameHello') and routes
 *   side-panel requests (startLesson / playSteps / getContext) to that frame.
 * - Help chat transport: holds the API settings and calls the CDC backend or the mock (chat/client.ts).
 * - Opens the side panel; plays pre-generated lesson audio in an offscreen document.
 * - Google Docs support is behind FLAGS.googleDocs (off): only then a content script is registered there.
 */
import { askTutor } from '../chat/client';
import type { Msg, PageContext, StartResult } from '../shared/messages';
import { getSettings } from '../shared/storage';
import { FLAGS } from '../shared/flags';

// Frame map lives in storage.session: MV3 workers are stopped when idle and lose memory.
type FrameMap = Record<string, { appFrame: boolean }>;
const key = (tabId: number) => `frames:${tabId}`;
async function getFrames(tabId: number): Promise<FrameMap> {
  const got = await chrome.storage.session.get(key(tabId));
  return (got[key(tabId)] as FrameMap | undefined) ?? {};
}
// Serialized: several frames say hello at once, and read-modify-write must not drop one.
let writes: Promise<void> = Promise.resolve();
function setFrame(tabId: number, frameId: number, appFrame: boolean): Promise<void> {
  writes = writes
    .then(async () => {
      const f = await getFrames(tabId);
      f[String(frameId)] = { appFrame };
      await chrome.storage.session.set({ [key(tabId)]: f });
    })
    .catch(() => {});
  return writes;
}
const forget = (tabId: number) => void chrome.storage.session.remove(key(tabId));

chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

chrome.tabs.onRemoved.addListener(forget);
// A new page in the tab: its frames will say hello again.
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading' && change.url) forget(tabId);
});

/** Prefer the frame that has the ribbon; else the top frame (lesson 0 runs on the landing page). */
async function pickFrame(tabId: number): Promise<number | null> {
  const f = await getFrames(tabId);
  const ids = Object.keys(f);
  if (!ids.length) return null;
  const app = ids.find((id) => f[id].appFrame);
  return Number(app ?? (f['0'] ? '0' : ids[0]));
}

async function activeTabId(given?: number): Promise<number | null> {
  if (given) return given;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab?.id ?? null;
}

async function toPage(msg: Msg & { tabId?: number }): Promise<StartResult | PageContext | null> {
  const tabId = await activeTabId(msg.tabId);
  if (!tabId) return { ok: false, reason: 'noTab' };
  const frameId = await pickFrame(tabId);
  if (frameId === null) return msg.type === 'getContext' ? null : { ok: false, reason: 'noContentScript' };
  try {
    return (await chrome.tabs.sendMessage(tabId, msg, { frameId })) as StartResult | PageContext;
  } catch {
    return msg.type === 'getContext' ? null : { ok: false, reason: 'noContentScript' };
  }
}

async function playAudio(url: string): Promise<void> {
  // Only packaged audio or https files; offscreen documents are the MV3 way to play sound.
  if (!/^(https:|chrome-extension:)/.test(url)) return;
  const has = await chrome.offscreen.hasDocument?.();
  if (!has) {
    await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK], justification: 'Lesson narration' });
  }
  await chrome.runtime.sendMessage({ type: 'offscreenPlay', url });
}

const fromExtensionPage = (sender: chrome.runtime.MessageSender) =>
  sender.id === chrome.runtime.id && !!sender.url && sender.url.startsWith(chrome.runtime.getURL(''));

chrome.runtime.onMessage.addListener((msg: Msg, sender, reply) => {
  switch (msg.type) {
    case 'frameHello': {
      const tabId = sender.tab?.id;
      if (tabId === undefined || sender.frameId === undefined) return false;
      void setFrame(tabId, sender.frameId, msg.appFrame);
      return false;
    }
    case 'startLesson':
    case 'playSteps':
    case 'getContext':
      // Only our own extension pages (side panel) may drive a tab — never a content script,
      // whose sender.url is the web page.
      if (!fromExtensionPage(sender)) return false;
      void toPage(msg).then(reply);
      return true;
    case 'openSidePanel': {
      const tabId = sender.tab?.id;
      if (tabId !== undefined) chrome.sidePanel.open({ tabId }).catch(() => {});
      return false;
    }
    case 'playAudio':
      void playAudio(msg.url).catch(() => {});
      return false;
    case 'chat':
      void getSettings()
        .then((s) => askTutor(msg.request, s))
        .then(reply, () => reply({ ok: false, error: 'network' }));
      return true;
  }
  return false;
});

if (FLAGS.googleDocs) {
  void chrome.scripting
    .registerContentScripts([{ id: 'gdocs', matches: ['https://docs.google.com/*'], js: ['content.js'], allFrames: true, runAt: 'document_idle' }])
    .catch(() => {});
}
