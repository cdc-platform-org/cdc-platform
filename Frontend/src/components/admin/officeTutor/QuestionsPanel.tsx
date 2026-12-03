/**
 * /admin/office-tutor, question log + curated answers. Filters put thumbs-down and unanswered
 * questions first; "Make curated answer" opens CuratedEditor prefilled from the question, and the
 * saved answer is then served before any AI call. Backend: GET /questions, /curated CRUD.
 */
import { useCallback, useEffect, useState } from 'react';
import { MessageSquarePlus, Pencil, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import { at, atf } from '../../../i18n/admin';
import { CuratedAnswer, deleteCurated, getCurated, getQuestions, OfficeApp, QuestionFilter, QuestionRow, updateCurated } from '../../../services/officeTutorAdminService';
import { CARD, INPUT } from './StatusAndKnowledge';
import CuratedEditor, { CuratedDraft } from './CuratedEditor';

const FILTERS: Array<{ value: QuestionFilter; label: string }> = [
  { value: 'attention', label: 'Needs attention' },
  { value: 'unanswered', label: 'Unanswered' },
  { value: 'down', label: 'Thumbs down' },
  { value: 'up', label: 'Thumbs up' },
  { value: 'all', label: 'All' },
];
const APPS: Array<{ value: OfficeApp | ''; label: string }> = [
  { value: '', label: 'All apps' },
  { value: 'excel', label: 'Excel' },
  { value: 'word', label: 'Word' },
  { value: 'powerpoint', label: 'PowerPoint' },
  { value: 'other', label: 'Other' },
];
const SOURCE_LABEL: Record<QuestionRow['answerSource'], string> = { curated: 'Curated', cache: 'Cache', model: 'AI', none: 'Not answered', pending: 'In progress', error: 'AI error' };

export default function QuestionsPanel() {
  const [filter, setFilter] = useState<QuestionFilter>('attention');
  const [app, setApp] = useState<OfficeApp | ''>('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; pageSize: number; items: QuestionRow[] } | null>(null);
  const [curated, setCurated] = useState<CuratedAnswer[]>([]);
  const [draft, setDraft] = useState<CuratedDraft | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [q, c] = await Promise.all([getQuestions(filter, app, page), getCurated()]);
      setData(q);
      setCurated(c);
    } catch {
      setError(at('Could not load the questions.'));
    }
  }, [filter, app, page]);
  useEffect(() => { void load(); }, [load]);

  const fromQuestion = (q: QuestionRow): CuratedDraft => ({
    app: q.app,
    question: q.question,
    answerKa: q.lang === 'ka' ? q.answer ?? '' : '',
    answerEn: q.lang === 'en' ? q.answer ?? '' : '',
    showMe: [],
    approved: true,
    sourceLogId: q.id,
  });

  const remove = async (id: string) => {
    if (!window.confirm(at('Delete this curated answer?'))) return;
    await deleteCurated(id);
    void load();
  };
  const toggleApproved = async (c: CuratedAnswer) => {
    await updateCurated(c.id, { approved: !c.approved });
    void load();
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <section className={CARD}>
        <h2 className="text-base font-semibold text-gray-900">{at('Questions')}</h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => (
            <button key={f.value} type="button" onClick={() => { setFilter(f.value); setPage(1); }} className={`rounded-full px-3 py-1 text-sm ${filter === f.value ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
              {at(f.label)}
            </button>
          ))}
          <select className={`${INPUT} ml-auto w-auto`} value={app} onChange={(e) => { setApp(e.target.value as OfficeApp | ''); setPage(1); }} aria-label={at('App')}>
            {APPS.map((a) => <option key={a.value} value={a.value}>{at(a.label)}</option>)}
          </select>
        </div>
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        <ul className="mt-4 divide-y divide-gray-100">
          {data?.items.length === 0 && <li className="py-6 text-center text-sm text-gray-400">{at('No questions here yet.')}</li>}
          {data?.items.map((q) => (
            <li key={q.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900">{q.question}</p>
                  {q.answer && <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-gray-600">{q.answer}</p>}
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-400">
                    <span>{new Date(q.createdAt).toLocaleString()}</span>
                    <span>{q.app} · {q.lang}</span>
                    <span>{at(SOURCE_LABEL[q.answerSource])}{q.model ? ` (${q.model})` : ''}</span>
                    {q.userEmail && <span>{q.userEmail}</span>}
                    {q.rating === 1 && <ThumbsUp className="h-3.5 w-3.5 text-emerald-600" aria-label={at('Thumbs up')} />}
                    {q.rating === -1 && <ThumbsDown className="h-3.5 w-3.5 text-red-600" aria-label={at('Thumbs down')} />}
                  </p>
                </div>
                <button type="button" onClick={() => setDraft(fromQuestion(q))} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                  <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
                  {at('Make curated answer')}
                </button>
              </div>
            </li>
          ))}
        </ul>
        {pages > 1 && (
          <div className="mt-3 flex items-center justify-end gap-2 text-sm">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border px-3 py-1 disabled:opacity-40">{at('Previous')}</button>
            <span className="text-gray-500">{atf('Page {0} of {1}', page, pages)}</span>
            <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded-lg border px-3 py-1 disabled:opacity-40">{at('Next')}</button>
          </div>
        )}
      </section>

      <section className={CARD}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-gray-900">{atf('Curated answers ({0})', curated.length)}</h2>
          <button type="button" onClick={() => setDraft({ app: 'excel', question: '', answerKa: '', answerEn: '', showMe: [], approved: true, sourceLogId: null })} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700">
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
            {at('New curated answer')}
          </button>
        </div>
        <p className="mt-1 text-sm text-gray-500">{at('Served before any AI call when a question is close enough. Free, and worded the way you want.')}</p>
        <ul className="mt-3 divide-y divide-gray-100">
          {curated.map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0 text-sm">
                <p className="font-medium text-gray-900">{c.question}</p>
                <p className="mt-0.5 line-clamp-2 text-gray-600">{c.answerKa}</p>
                <p className="mt-0.5 text-xs text-gray-400">{c.app}{c.showMe?.length ? ` · ${atf('{0} Show me steps', c.showMe.length)}` : ''}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button type="button" onClick={() => void toggleApproved(c)} className={`rounded-full px-2.5 py-0.5 text-xs ${c.approved ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                  {c.approved ? at('Approved') : at('Draft')}
                </button>
                <button type="button" onClick={() => setDraft({ ...c, showMe: c.showMe ?? [], sourceLogId: null, id: c.id })} className="rounded p-1.5 text-gray-500 hover:bg-gray-100" aria-label={at('Edit')}>
                  <Pencil className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" onClick={() => void remove(c.id)} className="rounded p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-600" aria-label={at('Delete')}>
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {draft && <CuratedEditor draft={draft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); void load(); }} />}
    </>
  );
}
