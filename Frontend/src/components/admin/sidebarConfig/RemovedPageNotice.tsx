/**
 * Shown instead of an admin page whose menu entry (or section) was removed. SUPER_ADMIN can restore it in place.
 */
import { useState } from 'react';
import Link from 'next/link';
import { Trash2 } from 'lucide-react';
import type { NavItem } from '../adminNav';
import { restoreKeys } from './menuKeys';
import { changeRemoved } from './useSidebarConfig';
import type { MenuText } from './MenuOverlays';

export default function RemovedPageNotice({ item, name, text, canRestore }: { item: NavItem; name: string; text: MenuText; canRestore: boolean }) {
  const [failed, setFailed] = useState(false);
  const restore = () => {
    setFailed(false);
    const keys = restoreKeys(item);
    changeRemoved((current) => current.filter((key) => !keys.includes(key))).catch(() => setFailed(true));
  };
  return (
    <div className="mx-auto mt-10 max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900/60">
      <Trash2 className="mx-auto h-8 w-8 text-gray-400" aria-hidden="true" />
      <h1 className="mt-3 text-lg font-semibold text-gray-900 dark:text-slate-100">{name}</h1>
      <p className="mt-2 text-sm text-gray-600 dark:text-slate-400">{canRestore ? text.removedPage : text.removedPageAsk}</p>
      {failed && <p role="alert" className="mt-2 text-sm text-red-500">{text.saveFailed}</p>}
      <div className="mt-5 flex justify-center gap-2">
        <Link href="/admin" className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 no-underline dark:border-slate-700 dark:text-slate-200">
          {text.toDashboard}
        </Link>
        {canRestore && (
          <button type="button" onClick={restore} className="cursor-pointer rounded-lg border-none bg-gradient-to-r from-cyan-500 to-purple-600 px-4 py-2 text-sm font-bold text-white">
            {text.restore}
          </button>
        )}
      </div>
    </div>
  );
}
