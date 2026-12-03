/**
 * Admin: the review of ONE proposed course update (a DRAFT knowledge version) - what changed (Before / After), the source of each change, editing
 * the proposed text, and the two decisions: "confirm and publish" or "reject". Nothing here changes what students see until the admin confirms; confirming
 * never touches lessons, progress or certificates of enrolled students. API: services/courseAgentService.ts -> Backend routes/admin/adminCourseAgent.ts.
 * All text is rendered as React text (never as HTML); a source link is shown only when it is https.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  ReviewChange, ReviewItemText, ReviewView, editKnowledgeItem, getReviewView, publishKnowledgeVersion, rejectKnowledgeVersion,
} from '../../../services/courseAgentService';

const CHANGE_LABEL: Record<ReviewChange['change'], { text: string; cls: string }> = {
  ADDED: { text: 'ახალი', cls: 'bg-emerald-100 text-emerald-800' },
  UPDATED: { text: 'შეცვლილი', cls: 'bg-amber-100 text-amber-800' },
  EXPIRED: { text: 'ვადაგასული (ამოიღება)', cls: 'bg-red-100 text-red-800' },
};
const input = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm';
const btn = 'rounded-lg px-4 py-2 text-sm font-semibold text-white border-none cursor-pointer disabled:opacity-50';
const btnLight = 'rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 cursor-pointer disabled:opacity-50';

const errorText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

function TextBox({ title, text, tone }: { title: string; text: ReviewItemText | null; tone: 'before' | 'after' }) {
  return (
    <div className={`rounded-lg border p-3 text-sm ${tone === 'before' ? 'border-gray-200 bg-gray-50' : 'border-emerald-200 bg-emerald-50'}`}>
      <p className="mb-1 text-xs font-bold uppercase tracking-wide text-gray-500">{title}</p>
      {text ? (
        <>
          <p className="font-semibold text-gray-900">{text.title}</p>
          <p className="mt-0.5 whitespace-pre-wrap break-words text-gray-700">{text.summary}</p>
          {text.details && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-gray-500">{text.details}</p>}
        </>
      ) : (
        <p className="text-gray-400">—</p>
      )}
    </div>
  );
}

export default function ReviewPanel({ versionId, onDecided }: { versionId: string; onDecided: () => void }) {
  const [view, setView] = useState<ReviewView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ key: string; title: string; summary: string; details: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setView(await getReviewView(versionId));
      setError(null);
    } catch (err) {
      setError(errorText(err, 'განახლების ჩატვირთვა ვერ მოხერხდა.'));
    }
  }, [versionId]);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>, fallback: string, done = false) {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (done) onDecided();
      else await load();
    } catch (err) {
      setError(errorText(err, fallback));
    } finally {
      setBusy(false);
    }
  }

  if (!view) return <p className="text-sm text-gray-500">{error ?? 'იტვირთება…'}</p>;
  const draft = view.version.status === 'DRAFT';

  return (
    <div className="mt-3 space-y-3">
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <p className="text-xs text-gray-500">
        შედარება: {view.baseline ? `მოქმედი ვერსია ${view.baseline.version}` : 'მოქმედი ცოდნა ჯერ არ არის'} → შეთავაზებული ვერსია {view.version.version}. უცვლელია: {view.unchanged}.
        {' '}დადასტურებით ცვლილება შედის ძალაში AI მასწავლებლისთვის; ჩარიცხული სტუდენტების პროგრესი და სერტიფიკატები არ იცვლება.
      </p>
      {view.changes.length === 0 && <p className="text-sm text-gray-500">ამ შეთავაზებაში ცვლილება არ არის.</p>}

      <ul className="space-y-3">
        {view.changes.map((c) => (
          <li key={c.stableKey} className="rounded-lg border border-gray-200 p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded-full px-2 py-0.5 font-bold ${CHANGE_LABEL[c.change].cls}`}>{CHANGE_LABEL[c.change].text}</span>
              <span className="rounded-full bg-gray-100 px-2 py-0.5 font-semibold text-gray-600">{c.kind}</span>
              {c.verified && <span className="rounded-full bg-sky-100 px-2 py-0.5 font-semibold text-sky-800">წყაროში დადასტურებულია</span>}
              {c.edited && <span className="rounded-full bg-violet-100 px-2 py-0.5 font-semibold text-violet-800">რედაქტირებულია ადმინის მიერ</span>}
              {c.asOfDate && <span className="text-gray-500">თარიღი: {c.asOfDate}</span>}
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <TextBox title="Before (მოქმედი)" text={c.before} tone="before" />
              <TextBox title="After (შეთავაზებული)" text={c.after} tone="after" />
            </div>
            {c.edited && c.proposed && <details className="mt-2 text-xs text-gray-500"><summary className="cursor-pointer">აგენტის თავდაპირველი ტექსტი</summary><p className="mt-1 font-semibold">{c.proposed.title}</p><p className="whitespace-pre-wrap break-words">{c.proposed.summary}</p></details>}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              {c.sourceUrl && /^https:\/\//i.test(c.sourceUrl) ? (
                <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate text-indigo-600">წყარო: {c.sourceUrl}</a>
              ) : (
                <span className="text-gray-400">წყარო არ არის (ზოგადი ცოდნა)</span>
              )}
              {draft && c.after && editing?.key !== c.stableKey && (
                <button type="button" className={btnLight} onClick={() => setEditing({ key: c.stableKey, title: c.after!.title, summary: c.after!.summary, details: c.after!.details ?? '' })}>ტექსტის რედაქტირება</button>
              )}
            </div>
            {editing?.key === c.stableKey && (
              <div className="mt-3 space-y-2 rounded-lg bg-gray-50 p-3">
                <input className={input} value={editing.title} maxLength={200} onChange={(e) => setEditing({ ...editing, title: e.target.value })} aria-label="სათაური" />
                <textarea className={input} rows={3} value={editing.summary} maxLength={1200} onChange={(e) => setEditing({ ...editing, summary: e.target.value })} aria-label="აღწერა" />
                <textarea className={input} rows={2} value={editing.details} maxLength={2000} onChange={(e) => setEditing({ ...editing, details: e.target.value })} aria-label="დეტალები (არასავალდებულო)" />
                <div className="flex gap-2">
                  <button type="button" className={`${btn} bg-indigo-600`} disabled={busy || editing.title.trim().length < 2 || editing.summary.trim().length < 10}
                    onClick={() => run(async () => { await editKnowledgeItem(versionId, editing.key, { title: editing.title, summary: editing.summary, details: editing.details.trim() || null }); setEditing(null); }, 'შენახვა ვერ მოხერხდა.')}>შენახვა</button>
                  <button type="button" className={btnLight} onClick={() => setEditing(null)}>გაუქმება</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>

      {draft && (
        <div className="flex flex-wrap gap-3 border-t border-gray-200 pt-3">
          <button type="button" className={`${btn} bg-emerald-600`} disabled={busy}
            onClick={() => { if (window.confirm('დადასტურდეს და გამოქვეყნდეს ეს განახლება? ის შევა ძალაში AI მასწავლებლისთვის (სტუდენტების პროგრესი და სერტიფიკატები უცვლელია).')) void run(() => publishKnowledgeVersion(versionId), 'გამოქვეყნება ვერ მოხერხდა.', true); }}>
            დადასტურება და გამოქვეყნება (PUBLIC)
          </button>
          <button type="button" className={`${btn} bg-red-600`} disabled={busy}
            onClick={() => { const reason = window.prompt('უარყოფის მიზეზი (მინ. 3 სიმბოლო):'); if (reason && reason.trim().length >= 3) void run(() => rejectKnowledgeVersion(versionId, reason.trim()), 'უარყოფა ვერ მოხერხდა.', true); }}>
            უარყოფა
          </button>
        </div>
      )}
    </div>
  );
}
