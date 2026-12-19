// "ცოდნის შევსება" in the Aia knowledge centre's sources tab (/admin/aia/knowledge), for one chosen folder:
//  - "მოიძიე და შეავსე საქაღალდე": the curator reads the folder's official registry sources (llms.txt / Markdown docs first) and writes
//    original Georgian notes, PENDING;
//  - "ტრანსკრიპტიდან ცოდნის შექმნა": the admin pastes an authoritative video's transcript (or describes a diagram); the concepts become
//    a Georgian note, PENDING. The video is never fetched, published or linked; its address is admin-only metadata;
//  - the folder's staleness period (material not confirmed for that long goes to the trash as "მოძველებული მასალა");
//  - Bulk Import: a JSON list of notes (written as given, VERIFIED unless PENDING is asked) and official pages (distilled, PENDING).
// Plain Georgian strings like the rest of the library. API: services/adminKnowledgeService.ts (Backend routes/admin/adminKnowledgeIngestion.ts).
import { FormEvent, useEffect, useState } from 'react';
import { BookOpenCheck, FileJson, Loader2, Search, Timer } from 'lucide-react';
import {
  BulkImportResult,
  DiscoveryResult,
  KnowledgeFolder,
  bulkImportKnowledge,
  discoverKnowledgeForFolder,
  distillKnowledgeText,
  getKnowledgeFolders,
  updateKnowledgeFolder,
} from '../../../services/adminKnowledgeService';
import { BULK_EXAMPLE, OUTCOME_LABEL, STALENESS_CHOICES, parseBulkJson } from './ingestionHelpers';
import { orderFolders } from './knowledgeLibraryLabels';

interface Props {
  /** Bumped by the page when the library changed (new folders). */
  refreshKey: number;
  /** Called after something was written, so the library reloads. */
  onChanged: () => void;
  /** Opens the library's PENDING tab. */
  onOpenDrafts?: () => void;
}

type Notice = { tone: 'ok' | 'warn' | 'error'; text: string; drafts?: boolean };
const NOTICE_TONE = { ok: 'bg-green-50 text-green-800', warn: 'bg-amber-50 text-amber-800', error: 'bg-red-50 text-red-700' } as const;
const INPUT = 'rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none';
const BTN = 'inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50';

function errorText(err: unknown, fallback: string): string {
  const response = (err as { response?: { status?: number; data?: { message?: string; code?: string } } })?.response;
  if (response?.data?.code === 'DAILY_CAP' || response?.status === 429) return 'დღევანდელი ლიმიტი ამოიწურა - სცადეთ მოგვიანებით.';
  if (response?.data?.code === 'AI_NOT_CONFIGURED') return 'Azure OpenAI არ არის ჩართული - ჩანაწერის შექმნა ახლა ვერ ხერხდება.';
  return response?.data?.message ? `${fallback} (${response.data.message})` : fallback;
}

export default function KnowledgeIngestionPanel({ refreshKey, onChanged, onOpenDrafts }: Props) {
  const [folders, setFolders] = useState<KnowledgeFolder[]>([]);
  const [folderId, setFolderId] = useState('');
  const [busy, setBusy] = useState<'discover' | 'distill' | 'bulk' | 'staleness' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [discovery, setDiscovery] = useState<DiscoveryResult | null>(null);
  const [bulk, setBulk] = useState<BulkImportResult | null>(null);
  const [distill, setDistill] = useState({ title: '', text: '', kind: 'transcript' as 'transcript' | 'diagram', originUrl: '' });
  const [bulkText, setBulkText] = useState('');

  useEffect(() => {
    getKnowledgeFolders().then((list) => setFolders(list.filter((f) => !f.slug.startsWith('aia-')))).catch(() => setFolders([]));
  }, [refreshKey]);

  const folder = folders.find((f) => f.id === folderId) ?? null;
  const start = (kind: NonNullable<typeof busy>) => {
    setBusy(kind);
    setNotice(null);
    setDiscovery(null);
    setBulk(null);
  };

  const discover = async () => {
    if (!folder) return;
    start('discover');
    try {
      const r = await discoverKnowledgeForFolder(folder.id);
      setDiscovery(r);
      setNotice(r.created.length ? { tone: 'ok', text: `დაემატა ${r.created.length} ჩანაწერი (PENDING) საქაღალდეში „${r.folder.nameKa}“.`, drafts: true } : { tone: 'warn', text: 'ახალი ჩანაწერი არ დაემატა - იხილეთ მიზეზები ქვემოთ.' });
      if (r.created.length) onChanged();
    } catch (err) {
      setNotice({ tone: 'error', text: errorText(err, 'მოძიება ვერ მოხერხდა.') });
    } finally {
      setBusy(null);
    }
  };

  const submitDistill = async (e: FormEvent) => {
    e.preventDefault();
    if (!folder) return;
    start('distill');
    try {
      const r = await distillKnowledgeText({ title: distill.title.trim(), text: distill.text, kind: distill.kind, folderId: folder.id, ...(distill.originUrl.trim() ? { originUrl: distill.originUrl.trim() } : {}) });
      setNotice(r.outcome === 'DUPLICATE' ? { tone: 'warn', text: `იგივე ტექსტი უკვე არსებობს: ${r.sourceFilename}.` } : { tone: 'ok', text: `შეიქმნა ჩანაწერი „${r.title}“ (PENDING${r.version > 1 ? `, ვერსია ${r.version}` : ''}).`, drafts: true });
      if (r.outcome !== 'DUPLICATE') {
        setDistill({ title: '', text: '', kind: distill.kind, originUrl: '' });
        onChanged();
      }
    } catch (err) {
      setNotice({ tone: 'error', text: errorText(err, 'ჩანაწერი ვერ შეიქმნა.') });
    } finally {
      setBusy(null);
    }
  };

  const submitBulk = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseBulkJson(bulkText);
    if (parsed.error) return setNotice({ tone: 'error', text: parsed.error });
    start('bulk');
    try {
      const r = await bulkImportKnowledge(parsed.items);
      setBulk(r);
      setNotice({ tone: r.failed ? 'warn' : 'ok', text: `დაემატა ${r.created}, უკვე არსებობდა ${r.duplicates}, ვერ დაემატა ${r.failed}.`, drafts: r.results.some((x) => x.stage === 'PENDING' && x.outcome !== 'FAILED' && x.outcome !== 'DUPLICATE') });
      if (r.created) onChanged();
    } catch (err) {
      setNotice({ tone: 'error', text: errorText(err, 'იმპორტი ვერ მოხერხდა.') });
    } finally {
      setBusy(null);
    }
  };

  const saveStaleness = async (days: number | null) => {
    if (!folder) return;
    start('staleness');
    try {
      await updateKnowledgeFolder(folder.id, { stalenessDays: days });
      setFolders((list) => list.map((f) => (f.id === folder.id ? { ...f, stalenessDays: days } : f)));
      setNotice({ tone: 'ok', text: days ? `„${folder.nameKa}“: ${days} დღეზე ძველი დაუდასტურებელი მასალა ურნაში გადავა („მოძველებული მასალა“).` : `„${folder.nameKa}“: მასალა ასაკის გამო ურნაში არ გადავა.` });
    } catch (err) {
      setNotice({ tone: 'error', text: errorText(err, 'ვადა ვერ შეინახა.') });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section data-testid="knowledge-ingestion" className="rounded-xl border border-teal-200 bg-teal-50/40 p-4">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
        <BookOpenCheck className="h-4 w-4 text-teal-600" aria-hidden="true" />
        ცოდნის შევსება საქაღალდეში
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        ყველა ჩანაწერი იწერება ჩვენი, სუფთა ქართული ენით და <strong>PENDING</strong> სტატუსით ელოდება თქვენს დადასტურებას. სხვა საიტის ვიდეო, მისი სურათი ან ბმული საიტზე არასდროს ქვეყნდება - მხოლოდ მისი შინაარსი, ჩვენი სიტყვებით.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select value={folderId} onChange={(e) => setFolderId(e.target.value)} aria-label="საქაღალდე" data-testid="ingestion-folder" className={`${INPUT} min-w-[220px]`}>
          <option value="">აირჩიეთ საქაღალდე…</option>
          {orderFolders(folders).map(({ folder: f, depth }) => (
            <option key={f.id} value={f.id}>{`${'— '.repeat(depth)}${f.nameKa}`}</option>
          ))}
        </select>
        <button type="button" disabled={!folder || busy !== null} onClick={() => void discover()} data-testid="ingestion-discover" className={`${BTN} bg-teal-600 text-white hover:bg-teal-500`}>
          {busy === 'discover' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
          {busy === 'discover' ? 'იძებნება…' : 'მოიძიე და შეავსე საქაღალდე'}
        </button>
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          <Timer className="h-3.5 w-3.5" aria-hidden="true" />
          მოძველების ვადა
          <select value={folder?.stalenessDays ?? ''} disabled={!folder || busy !== null} onChange={(e) => void saveStaleness(e.target.value ? Number(e.target.value) : null)} aria-label="მოძველების ვადა" data-testid="ingestion-staleness" className="rounded-md border border-slate-300 px-2 py-1 text-xs focus:border-teal-500 focus:outline-none">
            {STALENESS_CHOICES.map((c) => (
              <option key={c.label} value={c.days ?? ''}>{c.label}</option>
            ))}
            {folder?.stalenessDays && !STALENESS_CHOICES.some((c) => c.days === folder.stalenessDays) && <option value={folder.stalenessDays}>{folder.stalenessDays} დღე</option>}
          </select>
        </label>
      </div>

      {notice && (
        <div role={notice.tone === 'error' ? 'alert' : 'status'} className={`mt-3 rounded-lg px-3 py-2 text-xs ${NOTICE_TONE[notice.tone]}`}>
          {notice.text}
          {notice.drafts && onOpenDrafts && (
            <button type="button" onClick={onOpenDrafts} className="ml-2 font-semibold underline">ნახვა და დადასტურება</button>
          )}
        </div>
      )}
      {discovery && (discovery.skipped.length > 0 || discovery.failed.length > 0) && (
        <ul className="mt-2 space-y-0.5 rounded-lg bg-white px-3 py-2 text-[11px] text-slate-500">
          {[...discovery.skipped, ...discovery.failed].map((s) => <li key={s.source}>{s.source} - {s.reason}</li>)}
        </ul>
      )}

      <details className="mt-4 rounded-lg border border-slate-200 bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">ტრანსკრიპტიდან ცოდნის შექმნა (ვიდეო / დიაგრამა)</summary>
        <form onSubmit={submitDistill} className="mt-3 grid gap-2">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_200px]">
            <input value={distill.title} onChange={(e) => setDistill({ ...distill, title: e.target.value })} maxLength={140} placeholder="თემა, მაგ.: Blender-ის მოდიფიკატორები" aria-label="თემა" className={INPUT} />
            <select value={distill.kind} onChange={(e) => setDistill({ ...distill, kind: e.target.value as 'transcript' | 'diagram' })} aria-label="წყაროს სახე" className={INPUT}>
              <option value="transcript">ვიდეოს ტრანსკრიპტი</option>
              <option value="diagram">დიაგრამის აღწერა</option>
            </select>
          </div>
          <input value={distill.originUrl} onChange={(e) => setDistill({ ...distill, originUrl: e.target.value })} maxLength={500} placeholder="ორიგინალის მისამართი (არასავალდებულო, მხოლოდ ადმინისთვის)" aria-label="ორიგინალის მისამართი" className={INPUT} />
          <textarea value={distill.text} onChange={(e) => setDistill({ ...distill, text: e.target.value })} maxLength={60000} rows={7} placeholder="ჩასვით ტრანსკრიპტი ან დიაგრამის დეტალური აღწერა (მინიმუმ 200 სიმბოლო)" aria-label="ტრანსკრიპტი" data-testid="ingestion-distill-text" className={`${INPUT} text-xs leading-relaxed`} />
          <p className="text-[11px] text-slate-500">ორიგინალის მისამართი არ იხსნება და არც სტუდენტს უჩანს: ის მხოლოდ ვერსიების გასარჩევადაა. {distill.text.length.toLocaleString()} / 60 000</p>
          <button type="submit" disabled={!folder || busy !== null || distill.title.trim().length < 2 || distill.text.trim().length < 200} className={`${BTN} w-fit bg-slate-800 text-white hover:bg-slate-700`}>
            {busy === 'distill' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {busy === 'distill' ? 'იწერება…' : 'შექმენი ცოდნის ჩანაწერი'}
          </button>
          {!folder && <p className="text-[11px] text-amber-700">ჯერ აირჩიეთ საქაღალდე ზემოთ.</p>}
        </form>
      </details>

      <details className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold text-slate-800">Bulk Import (JSON)</summary>
        <form onSubmit={submitBulk} className="mt-3 grid gap-2">
          <p className="text-[11px] leading-relaxed text-slate-500">
            თითო ჩანაწერს სჭირდება <code>title</code>, <code>folderSlug</code> და ან <code>content</code> (მზა ტექსტი, VERIFIED თუ <code>&quot;stage&quot;: &quot;PENDING&quot;</code> არ წერია), ან <code>originUrl</code> - ოფიციალური გვერდი, რომელსაც აგენტი წაიკითხავს და ქართულ ჩანაწერად აქცევს (PENDING; ერთ იმპორტში მაქსიმუმ 6). მაქსიმუმ 50 ჩანაწერი.
          </p>
          <textarea value={bulkText} onChange={(e) => setBulkText(e.target.value)} rows={8} placeholder={BULK_EXAMPLE} aria-label="JSON სია" data-testid="ingestion-bulk-json" className={`${INPUT} font-mono text-xs`} />
          <button type="submit" disabled={busy !== null || !bulkText.trim()} className={`${BTN} w-fit bg-slate-800 text-white hover:bg-slate-700`}>
            {busy === 'bulk' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileJson className="h-4 w-4" aria-hidden="true" />}
            {busy === 'bulk' ? 'მიმდინარეობს…' : 'იმპორტი'}
          </button>
        </form>
        {bulk && (
          <ul data-testid="ingestion-bulk-results" className="mt-2 space-y-0.5 text-xs text-slate-700">
            {bulk.results.map((r) => (
              <li key={r.index}>
                <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${r.outcome === 'FAILED' ? 'bg-red-50 text-red-700' : r.outcome === 'DUPLICATE' ? 'bg-gray-100 text-gray-600' : 'bg-green-50 text-green-700'}`}>{OUTCOME_LABEL[r.outcome]}</span>
                {r.index + 1}. {r.title}{r.stage && r.outcome !== 'FAILED' ? ` · ${r.stage}` : ''}{r.reason ? ` - ${r.reason}` : ''}
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}
