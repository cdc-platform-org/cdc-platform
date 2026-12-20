// The knowledge library of the Aia knowledge centre (/admin/aia/knowledge, sources tab): folder tree on the left; on the right the
// filters (VERIFIED / PENDING / INTERNAL / trash, type, search), the vector index and link-freshness buttons, the "პრობლემური
// მასალები" queue of the RAG hygiene check (KnowledgeIssuesPanel: broken / outdated / duplicate -> trash or ignore), and the documents -
// including the PENDING ones the curator agent made, which an admin reads, edits, verifies ("Publish + Reindex") or trashes.
// Deleting for good happens only in the trash tab (the server refuses it elsewhere). Only PUBLISHED + PUBLIC documents reach visitors, the homepage
// assistant and Aia; the banner says so. API: services/adminKnowledgeService.ts (Backend routes/admin/adminKnowledgeLibrary.ts).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, ShieldCheck, Sparkles, TriangleAlert } from 'lucide-react';
import {
  CuratorStatus,
  KnowledgeDocument,
  KnowledgeDocumentPatch,
  KnowledgeFolder,
  KnowledgeIssue,
  KnowledgeResourceType,
  checkKnowledgeFreshness,
  createKnowledgeFolder,
  deleteKnowledgeSource,
  getCuratorStatus,
  getKnowledgeDocuments,
  getKnowledgeFolders,
  reindexKnowledge,
  updateKnowledgeDocument,
  updateKnowledgeFolder,
  uploadKnowledgeSource,
} from '../../../services/adminKnowledgeService';
import DocumentCard from './DocumentCard';
import FolderTree from './FolderTree';
import KnowledgeIssuesPanel from './KnowledgeIssuesPanel';
import { TYPE_LABEL, VIEW_TABS, ViewKey, filterOfView, freshnessSummary, inView, uploadOutcomeText } from './knowledgeLibraryLabels';

interface Props {
  /** Bumped by the page when something outside changed the library (an upload, a curator run). */
  refreshKey: number;
  /** The folder the admin is looking at: the upload form files new documents there. */
  onFolderChange?: (folderId: string | null) => void;
  /** The page asks for a tab (e.g. PENDING after a discovery run); `n` changes on every ask so the same tab can be asked twice. */
  viewRequest?: { key: ViewKey; n: number };
}

interface Message {
  tone: 'ok' | 'warn' | 'error';
  text: string;
}

const errorText = (err: unknown, fallback: string): string => {
  const data = (err as { response?: { data?: { message?: string } } })?.response?.data;
  return data?.message ? `${fallback} (${data.message})` : fallback;
};
const MESSAGE_TONE = { ok: 'border-green-200 bg-green-50 text-green-800', warn: 'border-amber-200 bg-amber-50 text-amber-800', error: 'border-red-200 bg-red-50 text-red-700' } as const;

export default function KnowledgeLibrary({ refreshKey, onFolderChange, viewRequest }: Props) {
  const [folders, setFolders] = useState<KnowledgeFolder[]>([]);
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [view, setView] = useState<ViewKey>('ALL');
  const [type, setType] = useState<KnowledgeResourceType | ''>('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyDoc, setBusyDoc] = useState<string | null>(null);
  const [busyTool, setBusyTool] = useState<'reindex' | 'freshness' | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [curator, setCurator] = useState<CuratorStatus | null>(null);
  const [issuesKey, setIssuesKey] = useState(0);
  const requestId = useRef(0);

  useEffect(() => {
    if (viewRequest) setView(viewRequest.key);
  }, [viewRequest]);

  // The search box waits a moment after typing.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    const mine = ++requestId.current;
    try {
      const [folderList, docs] = await Promise.all([
        getKnowledgeFolders(),
        getKnowledgeDocuments({ ...filterOfView(view), ...(folderId ? { folderId } : {}), ...(type ? { type } : {}), ...(search ? { q: search } : {}) }),
      ]);
      if (mine !== requestId.current) return; // a newer filter already asked
      setFolders(folderList);
      setDocuments(docs.filter((doc) => inView(view, doc)));
    } catch (err) {
      if (mine === requestId.current) setMessage({ tone: 'error', text: errorText(err, 'ბიბლიოთეკის ჩატვირთვა ვერ მოხერხდა.') });
    } finally {
      if (mine === requestId.current) setLoading(false);
    }
  }, [view, folderId, type, search]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    getCuratorStatus().then(setCurator).catch(() => setCurator(null));
  }, [refreshKey]);

  const selectFolder = (id: string | null) => {
    setFolderId(id);
    onFolderChange?.(id);
  };

  const patchDoc = async (doc: KnowledgeDocument, patch: KnowledgeDocumentPatch) => {
    setBusyDoc(doc.sourceFilename);
    setMessage(null);
    try {
      const result = await updateKnowledgeDocument(doc.sourceFilename, patch);
      if (patch.status === 'PUBLISHED') {
        const note = result.indexing?.embedding === 'done' ? 'ვექტორული ინდექსი განახლდა.' : result.indexing?.embedding === 'pending' ? 'ვექტორების ნაწილი ჯერ დარჩა: დააჭირეთ „ინდექსის განახლებას“.' : 'ვექტორული სერვისი მიუწვდომელია: ძიება ამ დროისთვის საკვანძო სიტყვებით მუშაობს.';
        setMessage({ tone: result.visibility === 'PUBLIC' ? (result.indexing?.embedding === 'unavailable' ? 'warn' : 'ok') : 'warn', text: result.visibility === 'PUBLIC' ? `გამოქვეყნდა: ${doc.title}. ${note}` : `სტატუსი: გამოქვეყნებული, მაგრამ INTERNAL — ის საჯაროდ არ ჩანს: ${doc.title}.` });
      } else if (patch.status === 'ARCHIVED') {
        setMessage({ tone: 'ok', text: `ურნაში გადავიდა: ${doc.title}. აღდგენა ან სამუდამო წაშლა - „ურნის“ ჩანართში.` });
      } else {
        setMessage({ tone: 'ok', text: `შენახულია: ${doc.title}.` });
      }
      setIssuesKey((n) => n + 1); // a trashed or edited document may leave the problem list
      await load();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err, 'ცვლილება ვერ შეინახა.') });
    } finally {
      setBusyDoc(null);
    }
  };

  const removeDoc = async (doc: KnowledgeDocument) => {
    setBusyDoc(doc.sourceFilename);
    setMessage(null);
    try {
      await deleteKnowledgeSource(doc.sourceFilename);
      setMessage({ tone: 'ok', text: `სამუდამოდ წაიშალა: ${doc.title}.` });
      await load();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err, 'წაშლა ვერ მოხერხდა.') });
    } finally {
      setBusyDoc(null);
    }
  };

  const resync = async (doc: KnowledgeDocument, file: File) => {
    if (file.name !== doc.sourceFilename) {
      setMessage({ tone: 'error', text: `ფაილის სახელი უნდა ემთხვეოდეს არსებულს: ${doc.sourceFilename}.` });
      return;
    }
    setBusyDoc(doc.sourceFilename);
    setMessage(null);
    try {
      setMessage({ tone: 'ok', text: uploadOutcomeText(doc.sourceFilename, await uploadKnowledgeSource(file)) });
      await load();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err, 'ატვირთვა ვერ მოხერხდა.') });
    } finally {
      setBusyDoc(null);
    }
  };

  const reindex = async () => {
    setBusyTool('reindex');
    setMessage(null);
    try {
      const r = await reindexKnowledge();
      if (!r.configured) setMessage({ tone: 'warn', text: 'ვექტორული ძიება ჯერ არ არის ჩართული (AZURE_OPENAI_EMBEDDING_DEPLOYMENT). ძიება საკვანძო სიტყვებით მუშაობს.' });
      else if (r.failed) setMessage({ tone: 'warn', text: 'ვექტორების შექმნისას Azure-მა შეცდომა დააბრუნა. სცადეთ მოგვიანებით; ძიება საკვანძო სიტყვებით მუშაობს.' });
      else setMessage({ tone: r.remaining > 0 ? 'warn' : 'ok', text: `დაიჭრა ${r.chunkedDocuments} დოკუმენტი, ვექტორი დაემატა ${r.embedded} ნაწილს${r.remaining > 0 ? `; დარჩა ${r.remaining} — დააჭირეთ ხელახლა` : '; ყველაფერი დაინდექსებულია'}.` });
      await load();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err, 'ინდექსის განახლება ვერ მოხერხდა.') });
    } finally {
      setBusyTool(null);
    }
  };

  const freshness = async () => {
    setBusyTool('freshness');
    setMessage(null);
    try {
      setMessage(freshnessSummary(await checkKnowledgeFreshness(true)));
      setIssuesKey((n) => n + 1); // the problems it found are listed in the block below
      await load();
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err, 'განახლებების შემოწმება ვერ მოხერხდა.') });
    } finally {
      setBusyTool(null);
    }
  };

  // A problem's title shows that document: its folder, every stage but the trash, and its name in the search box.
  const openIssue = (issue: KnowledgeIssue) => {
    setView('ALL');
    selectFolder(issue.folderId);
    setQuery(issue.title);
  };

  const draftTotal = folders.reduce((sum, f) => sum + f.counts.draft, 0);

  return (
    <section data-testid="knowledge-library" className="mb-6">
      <div role="note" data-testid="public-warning" className="mb-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>PUBLIC საქაღალდეები საჯაროა</strong> — მათ ხედავს ნებისმიერი ვიზიტორი, მთავარი გვერდის ასისტენტი და აია. ფასიანი ან კონფიდენციალური კონტენტი არ ატვირთოთ PUBLIC სტატუსით: მისთვის აირჩიეთ INTERNAL. კურატორი აგენტი მასალას PENDING-ში ათავსებს და თქვენს დადასტურებას ელოდება; გამონაკლისია მხოლოდ რვა ოფიციალური ვებ-დეველოპმენტის საიტი (MDN, react.dev, nextjs.org და სხვ.), რომლებიც პირდაპირ VERIFIED ხდება. სამუდამოდ წაშლა მხოლოდ ადმინს შეუძლია და მხოლოდ ურნიდან.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <FolderTree
          folders={folders}
          selectedId={folderId}
          onSelect={selectFolder}
          onCreate={async (nameKa, parentId) => {
            try {
              await createKnowledgeFolder({ nameKa, parentId });
              await load();
            } catch (err) {
              setMessage({ tone: 'error', text: errorText(err, 'საქაღალდის შექმნა ვერ მოხერხდა.') });
              throw err;
            }
          }}
          onRename={async (id, nameKa) => {
            try {
              await updateKnowledgeFolder(id, { nameKa });
              await load();
            } catch (err) {
              setMessage({ tone: 'error', text: errorText(err, 'გადარქმევა ვერ მოხერხდა.') });
              throw err;
            }
          }}
        />

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label="დოკუმენტების ხედი" className="flex flex-wrap gap-1 rounded-lg bg-gray-100 p-1">
              {VIEW_TABS.map((tab) => (
                <button key={tab.key} type="button" role="tab" aria-selected={view === tab.key} onClick={() => setView(tab.key)} data-testid={`view-${tab.key}`} className={`rounded-md px-3 py-1.5 text-xs font-medium ${view === tab.key ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}>
                  {tab.label}
                  {tab.key === 'DRAFT' && draftTotal > 0 && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">{draftTotal}</span>}
                </button>
              ))}
            </div>
            <select value={type} onChange={(e) => setType(e.target.value as KnowledgeResourceType | '')} aria-label="ტიპი" className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none">
              <option value="">ყველა ტიპი</option>
              {(Object.keys(TYPE_LABEL) as KnowledgeResourceType[]).map((key) => (
                <option key={key} value={key}>{TYPE_LABEL[key]}</option>
              ))}
            </select>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ძიება…" aria-label="ძიება" className="min-w-[140px] flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none" />
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={reindex} disabled={busyTool !== null} data-testid="reindex" className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">
              {busyTool === 'reindex' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              ინდექსის განახლება (Reindex)
            </button>
            <button type="button" onClick={freshness} disabled={busyTool !== null} data-testid="freshness" className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50">
              {busyTool === 'freshness' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
              შეამოწმე განახლებები
            </button>
            {curator && (
              <span data-testid="curator-status" className="inline-flex items-center gap-1.5 text-[11px] text-gray-500">
                <Sparkles className="h-3.5 w-3.5 text-violet-500" aria-hidden="true" />
                კურატორი: {curator.aiConfigured ? 'AI ჩართულია' : 'AI არ არის კონფიგურირებული'} · {curator.embeddingsConfigured ? 'ვექტორები ჩართულია' : 'ვექტორები გამორთულია'} · {curator.searchProvider ? `ძიება: ${curator.searchProvider}` : 'ძიება: მხოლოდ ოფიციალური რეესტრი'} · დღეს დარჩა {curator.runsLeftToday} გაშვება
              </span>
            )}
          </div>

          {message && (
            <div role="status" data-testid="library-message" data-tone={message.tone} className={`mb-3 rounded-lg border px-4 py-2.5 text-xs ${MESSAGE_TONE[message.tone]}`}>
              {message.text}
            </div>
          )}

          <KnowledgeIssuesPanel refreshKey={refreshKey + issuesKey} onOpen={openIssue} onChanged={() => void load()} />

          {loading ? (
            <p className="text-sm text-gray-400">იტვირთება…</p>
          ) : documents.length === 0 ? (
            <p data-testid="library-empty" className="rounded-xl border border-dashed border-gray-300 px-4 py-8 text-center text-xs text-gray-400">
              {view === 'ARCHIVED' ? 'ურნა ცარიელია.' : 'ამ ფილტრით დოკუმენტი არ არის. ატვირთეთ ფაილი ზემოთ ან გაუშვით კურატორი აგენტი.'}
            </p>
          ) : (
            <ul className="space-y-3" aria-busy={busyDoc !== null}>
              {documents.map((doc) => (
                <DocumentCard key={doc.sourceFilename} doc={doc} folders={folders} busy={busyDoc === doc.sourceFilename} onPatch={(patch) => void patchDoc(doc, patch)} onDelete={() => void removeDoc(doc)} onResync={(file) => void resync(doc, file)} />
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
