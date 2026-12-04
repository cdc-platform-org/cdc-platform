/**
 * Content script for the CDC website page /office-tutor/connect only (see manifest.json).
 * The page posts {type:'cdc-office-tutor-token', token, apiBaseUrl} to itself after the learner
 * presses Connect; this script checks it and hands it to the background worker, which stores it
 * (background/index.ts 'connectToken'), then tells the page 'cdc-office-tutor-connected'.
 */
import { allowedApiBase, isConnectPage, isDeviceToken } from '../shared/cdc';

if (isConnectPage(location.href)) {
  window.addEventListener('message', (e: MessageEvent) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const data = e.data as { type?: unknown; token?: unknown; apiBaseUrl?: unknown } | null;
    if (!data || data.type !== 'cdc-office-tutor-token') return;
    const apiBaseUrl = allowedApiBase(data.apiBaseUrl, location.origin);
    if (!apiBaseUrl || !isDeviceToken(data.token)) return;
    chrome.runtime
      .sendMessage({ type: 'connectToken', token: data.token, apiBaseUrl })
      .then((res: { ok?: boolean } | undefined) => {
        if (res?.ok) window.postMessage({ type: 'cdc-office-tutor-connected' }, location.origin);
      })
      .catch(() => {});
  });
}
