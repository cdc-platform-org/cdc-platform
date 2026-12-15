// Book Engine — Manuscript tab: outline (gate 1) then chapters (gate 2 per chapter). Every paid action shows its cost first
// (standing rule: cost before the click) and the server re-checks all spending caps before calling the model.
import { useCallback, useEffect, useState } from 'react';
import {
  approveChapter, approveOutline, ChapterRow, CostEstimate, draftChapter, estimateChapter, estimateOutline, generateOutline, getChapter,
  getOutline, listChapters, OutlineRow, StudioProject,
} from '../../services/bookStudioService';
import { EngineCopy } from './engineCopy';
import { engineErrorMessage } from './engineUtils';

const STATUS_STYLE: Record<ChapterRow['status'], string> = {
  DRAFT: 'bg-gray-100 text-gray-700', QA_FAILED: 'bg-red-100 text-red-700', READY_FOR_REVIEW: 'bg-emerald-100 text-emerald-700', APPROVED: 'bg-indigo-100 text-indigo-700',
};

export default function ManuscriptTab({ c, project }: { c: EngineCopy; project: StudioProject }) {
  const [outline, setOutline] = useState<OutlineRow | null>(null);
  const [chapters, setChapters] = useState<ChapterRow[]>([]);
  const [params, setParams] = useState({ chapters: 10, words: 1500 });
  const [estimates, setEstimates] = useState<Record<string, CostEstimate>>({});
  const [detail, setDetail] = useState<ChapterRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const [o, ch] = await Promise.all([getOutline(project.id), listChapters(project.id)]);
    setOutline(o);
    setChapters(ch);
  }, [project.id]);
  useEffect(() => { load().catch((e) => setMessage({ ok: false, text: engineErrorMessage(e, c) })); }, [load, c]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setMessage(null);
    try { await fn(); await load(); } catch (e) { setMessage({ ok: false, text: engineErrorMessage(e, c) }); } finally { setBusy(false); }
  }
  const showCost = (key: string, fn: () => Promise<CostEstimate>) => run(async () => { const est = await fn(); setEstimates((m) => ({ ...m, [key]: est })); });
  const costLine = (est?: CostEstimate) => (est ? c.cost(est.expectedUsd ?? est.estimateUsd ?? 0, est.worstCaseUsd) : null);
  const approvedOutline = outline?.status === 'APPROVED';
  const next = chapters.length + 1;

  return (
    <section className="space-y-6">
      {project.language === 'KA' && <p className="max-w-3xl rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{c.kaNote} {c.kaMaxWords}</p>}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-gray-900">{c.outlineTitle}</h2>
        {!approvedOutline && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm text-gray-600">{c.chapterCount}
              <input type="number" min={3} max={40} value={params.chapters} onChange={(e) => setParams({ ...params, chapters: Number(e.target.value) })} className="mt-1 block w-28 rounded border border-gray-300 px-2 py-1" />
            </label>
            <label className="text-sm text-gray-600">{c.wordsPerChapter}
              <input type="number" min={300} max={project.language === 'KA' ? 3000 : 5000} step={100} value={params.words} onChange={(e) => setParams({ ...params, words: Number(e.target.value) })} className="mt-1 block w-28 rounded border border-gray-300 px-2 py-1" />
            </label>
            <button type="button" disabled={busy} onClick={() => showCost('outline', () => estimateOutline(project.id, params.chapters, params.words))} className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700">{c.showCost}</button>
            {estimates.outline && (
              <button type="button" disabled={busy} onClick={() => run(() => generateOutline(project.id, params.chapters, params.words))} className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{c.generate}</button>
            )}
          </div>
        )}
        {costLine(estimates.outline) && !approvedOutline && <p className="text-sm text-gray-600">{costLine(estimates.outline)}</p>}
        {outline && (
          <div className="rounded-xl border border-gray-200 p-4">
            <p className="font-semibold text-gray-900">{outline.json.title}</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-gray-700">
              {outline.json.chapters.map((ch) => <li key={ch.number}><strong>{ch.title}</strong> — {ch.summary}</li>)}
            </ol>
            {approvedOutline ? <p className="mt-3 text-sm font-semibold text-indigo-700">{c.approved}</p> : (
              <button type="button" disabled={busy} onClick={() => { if (window.confirm(c.approveOutlineWarn)) void run(() => approveOutline(project.id)); }} className="mt-3 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white">{c.approve}</button>
            )}
          </div>
        )}
      </div>

      {approvedOutline && outline && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold text-gray-900">{c.chapters}</h2>
          <ul className="space-y-2">
            {outline.json.chapters.map((oc) => {
              const done = chapters.find((x) => x.number === oc.number);
              const key = `ch${oc.number}`;
              const canDraft = oc.number <= next && done?.status !== 'APPROVED';
              return (
                <li key={oc.number} className="rounded-xl border border-gray-200 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-gray-900">{oc.number}. {oc.title}</span>
                    {done && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[done.status]}`}>{c.status[done.status]}</span>}
                    {done && <span className="text-xs text-gray-500">{done.wordCount} {c.words}</span>}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {canDraft && <button type="button" disabled={busy} onClick={() => showCost(key, () => estimateChapter(project.id, oc.number))} className="rounded border border-gray-300 px-2.5 py-1 text-xs font-semibold text-gray-700">{c.showCost}</button>}
                    {canDraft && estimates[key] && <button type="button" disabled={busy} onClick={() => run(() => draftChapter(project.id, oc.number))} className="rounded bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">{done ? c.redraft : c.draft}</button>}
                    {done?.status === 'READY_FOR_REVIEW' && <button type="button" disabled={busy} onClick={() => run(() => approveChapter(project.id, oc.number))} className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white">{c.approve}</button>}
                    {done && <button type="button" onClick={() => getChapter(project.id, oc.number).then(setDetail).catch((e) => setMessage({ ok: false, text: engineErrorMessage(e, c) }))} className="text-xs font-semibold text-indigo-600 hover:underline">QA</button>}
                  </div>
                  {costLine(estimates[key]) && <p className="mt-1 text-xs text-gray-600">{costLine(estimates[key])}</p>}
                </li>
              );
            })}
          </ul>
          {detail?.qaReport && (
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm">
              <p className="font-semibold">{detail.qaReport.ok ? c.qaPassed : c.qaFailed} · {detail.number}. {detail.title}</p>
              {!!detail.qaReport.editorFindings?.length && (
                <div className="mt-2">
                  <p className="text-xs font-semibold text-red-700">{c.editorFindings}</p>
                  <ul className="mt-1 space-y-1 text-xs text-gray-700">
                    {detail.qaReport.editorFindings.map((f, n) => <li key={n}>[{f.category}] „{f.span}“ {f.suggestion}</li>)}
                  </ul>
                </div>
              )}
              <ul className="mt-2 space-y-1 text-xs text-gray-700">
                {detail.qaReport.issues.map((i, n) => <li key={n}><span className={i.severity === 'ERROR' ? 'font-semibold text-red-700' : 'text-amber-700'}>{i.severity}</span> {i.code}{i.paragraph ? ` ¶${i.paragraph}` : ''}: {i.detail}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
      {busy && <p className="text-sm text-gray-500">{c.working}</p>}
      {message && <p role="alert" className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-red-600'}`}>{message.text}</p>}
    </section>
  );
}
