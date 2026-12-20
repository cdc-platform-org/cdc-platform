// Small hint under the Google sign-in button, shown only inside the Facebook /
// Messenger in-app browser: Google often asks for a bare password there
// instead of showing the account picker, so we suggest opening the page in
// Chrome or Safari and offer a "copy link" button to make that one paste.
//
// Detection lives in utils/inAppBrowser.ts (unit-tested), text in
// inAppBrowserHintCopy.ts. Rendered by GoogleSignInButton, so it covers
// /auth/login, /auth/register and AuthModal.
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { isFacebookInAppBrowser } from '../../utils/inAppBrowser';
import { inAppBrowserHintCopy } from './inAppBrowserHintCopy';

type CopyStatus = 'idle' | 'copied' | 'failed';

// The async Clipboard API is missing or permission-denied in some webviews
// (older FB Android builds in particular), so fall back to the legacy
// execCommand path before giving up.
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export default function InAppBrowserHint() {
  // router.locale, not GoogleSignInButton's `lang` prop: that one collapses
  // tr/hy/az to en, while the hint has its own text for all 9 locales.
  const copy = inAppBrowserHintCopy(useRouter().locale);
  // Decided after mount only: the server has no navigator, and rendering the
  // hint during SSR would cause a hydration mismatch for every other visitor.
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState<CopyStatus>('idle');
  const [pageUrl, setPageUrl] = useState('');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setVisible(isFacebookInAppBrowser(navigator.userAgent));
    return () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, []);

  if (!visible) return null;

  const handleCopy = async () => {
    const url = window.location.href;
    setPageUrl(url);
    const ok = await copyText(url);
    setStatus(ok ? 'copied' : 'failed');
    if (resetTimer.current) clearTimeout(resetTimer.current);
    if (ok) resetTimer.current = setTimeout(() => setStatus('idle'), 2500);
  };

  return (
    <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2.5 text-xs leading-5 text-slate-700 dark:border-indigo-400/20 dark:bg-indigo-500/10 dark:text-slate-300">
      <div className="flex items-start gap-2">
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500 dark:text-indigo-300">
          <path
            fillRule="evenodd"
            d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-7-4a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM9 9a.75.75 0 0 0 0 1.5h.253a.25.25 0 0 1 .244.304l-.459 2.066A1.75 1.75 0 0 0 10.747 15H11a.75.75 0 0 0 0-1.5h-.253a.25.25 0 0 1-.244-.304l.459-2.066A1.75 1.75 0 0 0 9.253 9H9Z"
            clipRule="evenodd"
          />
        </svg>
        <p className="flex-1">{copy.hint}</p>
      </div>
      <div className="mt-2 flex items-center justify-end gap-2">
        <span aria-live="polite" className="text-emerald-700 dark:text-emerald-300">
          {status === 'copied' ? copy.linkCopied : ''}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex min-h-[36px] items-center rounded-md border border-indigo-200 bg-white px-3 font-semibold text-indigo-700 transition-colors hover:bg-indigo-50 dark:border-indigo-400/30 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-slate-800"
        >
          {copy.copyLink}
        </button>
      </div>
      {status === 'failed' && (
        // Last resort when no copy path works: show the URL selected, so a
        // long-press gives the system "Copy" menu.
        <label className="mt-2 block">
          <span className="block">{copy.copyManually}</span>
          <input
            readOnly
            value={pageUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          />
        </label>
      )}
    </div>
  );
}
