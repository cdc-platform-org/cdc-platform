// "პრობლემური მასალები (N)" in the knowledge centre (/admin/aia/knowledge, sources tab): the RAG hygiene queue - broken links,
// outdated and duplicate material the freshness / hygiene check found (Backend knowledgeCurator/hygiene.ts). The agent only queues;
// here the admin moves chosen documents to the trash (the server drops their vectors at once) or ignores a problem.
// Clicking a title filters the library below to that document (onOpen). API: services/adminKnowledgeService.ts.
import { useCallback, useEffect, useState } from 'react';
import { EyeOff, Loader2, ShieldAlert, Trash2 } from 'lucide-react';
import { KnowledgeIssue, getKnowledgeIssues, ignoreKnowledgeIssue, trashKnowledgeIssues } from '../../../services/adminKnowledgeService';
import { ISSUE_TYPE_LABEL, ISSUE_TYPE_TONE, issueUrls, keepListed, toggleAll, toggleOne, trashOutcomeText } from './knowledgeIssueLabels';

interface Props {
  /** Bumped by the library after a check or a change, so the list reloads. */
  refreshKey: number;
  /** Show this document in the library (folder + search). */
  onOpen: (issue: KnowledgeIssue) => void;
  /** Something was trashed: the library reloads its documents. */
  onChanged: () => void;
}

const errorText = (err: unknown, fallback: string): string => {
  const data = (err as { response?: { data?: { message?: string } } })?.response?.data;
  return data?.message ? `${fallback} (${data.message})` : fallback;
};

export default function KnowledgeIssuesPanel({ refreshKey, onOpen, onChanged }: Props) {
  const [items, setItems] = useState<KnowledgeIssue[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null); // 'bulk' or an issue id
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const { items: list } = await getKnowledgeIssues();
      setItems(list);
      setSelected((prev) => keepListed(prev, list.map((item) => item.id)));
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err, 'პრობლემური მასალების ჩატვირთვა ვერ მოხერხდა.') });
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const trash = async (ids: string[], busyKey: string) => {
    setBusy(busyKey);
    setMessage(null);
    try {
      const result = await trashKnowledgeIssues(ids);
      setMessage({ tone: 'ok', text: trashOutcomeText(result.trashed.length, result.skipped.length) });
      await load();
      if (result.trashed.length) onChanged();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err, 'ურნაში გადატანა ვერ მოხერხდა.') });
    } finally {
      setBusy(null);
    }
  };

  const ignore = async (issue: KnowledgeIssue) => {
    setBusy(issue.id);
    setMessage(null);
    try {
      await ignoreKnowledgeIssue(issue.id);
      setMessage({ tone: 'ok', text: `დაიგნორდა: ${issue.title}. ხელახლა გამოჩნდება მხოლოდ მაშინ, თუ პრობლემა შეიცვლება.` });
      await load();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err, 'დაიგნორება ვერ მოხერხდა.') });
    } finally {
      setBusy(null);
    }
  };

  if (!loaded) return null;
  const ids = items.map((item) => item.id);
  const allChosen = ids.length > 0 && ids.every((id) => selected.has(id));

  return (
    <section data-testid="knowledge-issues" aria-label="პრობლემური მასალები" className="mb-4 rounded-xl border border-gray-200 bg-white">
      <header className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-4 py-3">
        <ShieldAlert className={`h-4 w-4 ${items.length ? 'text-red-500' : 'text-emerald-500'}`} aria-hidden="true" />
        <h3 className="text-sm font-semibold text-gray-900">პრობლემური მასალები ({items.length})</h3>
        {items.length > 0 && (
          <>
            <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-gray-600">
              <input type="checkbox" checked={allChosen} onChange={() => setSelected((prev) => toggleAll(prev, ids))} data-testid="issues-select-all" className="h-3.5 w-3.5 rounded border-gray-300" />
              ყველას მონიშვნა
            </label>
            <button type="button" onClick={() => void trash([...selected], 'bulk')} disabled={selected.size === 0 || busy !== null} data-testid="issues-trash-selected" className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-40">
              {busy === 'bulk' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
              მონიშნულების ურნაში გადატანა ({selected.size})
            </button>
          </>
        )}
      </header>

      {message && (
        <p role="status" data-testid="issues-message" className={`mx-4 mt-3 rounded-lg border px-3 py-2 text-xs ${message.tone === 'ok' ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
          {message.text}
        </p>
      )}

      {items.length === 0 ? (
        <p className="px-4 py-3 text-xs text-gray-500">ყველაფერი რიგზეა: გატეხილი ბმული, მოძველებული ან დუბლიკატი მასალა არ მოიძებნა.</p>
      ) : (
        <ul className="max-h-[420px] divide-y divide-gray-100 overflow-y-auto" aria-busy={busy !== null}>
          {items.map((issue) => {
            const urls = issue.issueType === 'BROKEN_LINK' ? issueUrls(issue.detail) : [];
            return (
              <li key={issue.id} data-testid="issue-row" className="flex items-start gap-3 px-4 py-3">
                <input
                  type="checkbox"
                  aria-label={`მონიშვნა: ${issue.title}`}
                  checked={selected.has(issue.id)}
                  onChange={() => setSelected((prev) => toggleOne(prev, issue.id))}
                  className="mt-1 h-3.5 w-3.5 rounded border-gray-300"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => onOpen(issue)} className="truncate text-left text-sm font-medium text-indigo-700 hover:underline" title="ბიბლიოთეკაში ჩვენება">
                      {issue.title}
                    </button>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${ISSUE_TYPE_TONE[issue.issueType]}`}>{ISSUE_TYPE_LABEL[issue.issueType]}</span>
                    {issue.docStatus === 'DRAFT' && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-600">PENDING</span>}
                  </div>
                  <p className="mt-0.5 text-xs text-gray-700">{issue.reason}</p>
                  <p className="mt-0.5 truncate text-[11px] text-gray-400">
                    {issue.folderPath ?? 'საქაღალდის გარეშე'}
                    {urls.length > 0 && ` · ${urls.join(', ')}`}
                    {` · შემოწმდა ${new Date(issue.checkedAt).toLocaleDateString('ka-GE')}`}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                  <button type="button" onClick={() => void trash([issue.id], issue.id)} disabled={busy !== null} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50 disabled:opacity-40">
                    {busy === issue.id ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <Trash2 className="h-3 w-3" aria-hidden="true" />}
                    ურნაში გადატანა
                  </button>
                  <button type="button" onClick={() => void ignore(issue)} disabled={busy !== null} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-40">
                    <EyeOff className="h-3 w-3" aria-hidden="true" />
                    დაიგნორება
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
