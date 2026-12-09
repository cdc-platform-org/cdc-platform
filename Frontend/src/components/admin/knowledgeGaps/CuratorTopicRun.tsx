// "უახლესი წყაროების მოძიება (AI აგენტი)" at the top of the Aia knowledge centre's sources tab (/admin/aia/knowledge): the admin gives a
// topic, a folder and a material type (text / official docs / photo / video link); the curator agent reads only official, allow-listed
// sources, checks every link for real and writes what it finds as PENDING drafts; only pages from the eight official web-development sites are VERIFIED by the agent itself. Text drafts wait in the
// library's PENDING tab, photo / video drafts in the "Videos and photos" tab; there the admin reads the source link and the link check,
// edits, verifies with one click or trashes. Topics Aia herself missed are curated from KnowledgeGapsPanel.tsx just below.
// API: services/adminKnowledgeService.ts runKnowledgeCurator (Backend routes/admin/adminKnowledgeLibrary.ts, autoVerify).
import { FormEvent, useEffect, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { CuratorMaterialType, CuratorRunResult, KnowledgeFolder, getKnowledgeFolders, runKnowledgeCurator } from '../../../services/adminKnowledgeService';

interface Props {
  /** Called after a run that wrote something, so the library reloads. */
  onCurated?: () => void;
  /** "Open the drafts": documents -> the library's PENDING tab, media -> the media tab. */
  onOpenDrafts?: (kind: 'documents' | 'media') => void;
}

const MATERIALS: { value: CuratorMaterialType; label: string }[] = [
  { value: 'TEXT', label: 'ტექსტი / სახელმძღვანელო' },
  { value: 'DOCS', label: 'ოფიციალური დოკუმენტაცია' },
  { value: 'PHOTO', label: 'ფოტო (ბმული)' },
  { value: 'VIDEO', label: 'ვიდეო ფრაგმენტი / ბმული' },
];

function errorText(err: unknown): string {
  const data = (err as { response?: { status?: number; data?: { message?: string; code?: string } } })?.response;
  if (data?.data?.code === 'DAILY_CAP' || data?.status === 429) return 'დღევანდელი ლიმიტი ამოიწურა - სცადეთ ხვალ.';
  return data?.data?.message ? `აგენტმა ვერ იმუშავა (${data.data.message}).` : 'აგენტმა ვერ იმუშავა. სცადეთ მოგვიანებით.';
}

export default function CuratorTopicRun({ onCurated, onOpenDrafts }: Props) {
  const [topic, setTopic] = useState('');
  const [material, setMaterial] = useState<CuratorMaterialType>('TEXT');
  const [folderId, setFolderId] = useState('');
  const [folders, setFolders] = useState<KnowledgeFolder[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CuratorRunResult | null>(null);
  const isMedia = material === 'PHOTO' || material === 'VIDEO';

  useEffect(() => {
    getKnowledgeFolders().then(setFolders).catch(() => setFolders([]));
  }, []);

  const run = async (e: FormEvent) => {
    e.preventDefault();
    const clean = topic.trim();
    if (!clean) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await runKnowledgeCurator({ topic: clean, materialType: material, ...(folderId && !isMedia ? { folderId } : {}) });
      setResult(r);
      if (r.created.length > 0) onCurated?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section data-testid="curator-topic-run" className="rounded-xl border border-violet-200 bg-violet-50/40 p-4">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
        <Sparkles className="h-4 w-4 text-violet-600" aria-hidden="true" />
        უახლესი წყაროების მოძიება (AI აგენტი)
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        აგენტი კითხულობს მხოლოდ ოფიციალურ, საჯარო წყაროებს და ყველა ბმულს რეალურად ამოწმებს (გატეხილი ან უცხო საიტის ბმული არ შემოდის). ნაპოვნი მასალა <strong>PENDING</strong> სტატუსით ჩადის და თქვენს დადასტურებას ელოდება. გამონაკლისია მხოლოდ ოფიციალური ვებ-დეველოპმენტის დოკუმენტაცია (MDN, react.dev, nextjs.org, typescriptlang.org, nodejs.org, tailwindcss.com, web.dev, postgresql.org): ის პირდაპირ <strong>VERIFIED</strong> ხდება. ერთ მოძიებაზე მაქსიმუმ რამდენიმე გვერდი/ბმული მუშავდება.
      </p>
      <form onSubmit={run} className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_200px_200px_auto]">
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          maxLength={160}
          placeholder="თემა, მაგ.: HTML და CSS, Python, Figma, Git"
          aria-label="თემა აგენტისთვის"
          className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-violet-500 focus:outline-none"
        />
        <select value={material} onChange={(e) => setMaterial(e.target.value as CuratorMaterialType)} aria-label="მასალის ტიპი" data-testid="curator-material" className="rounded-lg border border-slate-300 px-2 py-2 text-sm focus:border-violet-500 focus:outline-none">
          {MATERIALS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
        <select value={isMedia ? '' : folderId} onChange={(e) => setFolderId(e.target.value)} disabled={isMedia} aria-label="საქაღალდე" data-testid="curator-folder" className="rounded-lg border border-slate-300 px-2 py-2 text-sm focus:border-violet-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400">
          <option value="">{isMedia ? 'მედია-საქაღალდე (ავტომატური)' : 'საქაღალდე: ავტომატურად'}</option>
          {!isMedia && folders.map((f) => (
            <option key={f.id} value={f.id}>{f.nameKa}</option>
          ))}
        </select>
        <button type="submit" disabled={busy || !topic.trim()} data-testid="curator-topic-submit" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
          {busy ? 'აგენტი ეძებს…' : 'მოძებნე'}
        </button>
      </form>
      {isMedia && <p className="mt-2 text-[11px] text-slate-500">ფოტო და ვიდეო ბმულებს აგენტი ძიების სერვისით პოულობს (თუ ჩართულია); დრაფტი „ვიდეო და ფოტო“ ჩანართში გამოჩნდება.</p>}
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      {result && (
        <div role="status" className="mt-3 space-y-1 rounded-lg bg-white px-3 py-2 text-xs text-slate-700">
          {result.created.length === 0 ? (
            <p>ახალი დრაფტი არ დაემატა.</p>
          ) : (
            <>
              <ul className="space-y-0.5">
                {result.created.map((c) => (
                  <li key={c.sourceFilename}>
                    <span className="mr-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">PENDING</span>
                    {c.title}
                  </li>
                ))}
              </ul>
              {onOpenDrafts && (
                <button type="button" data-testid="curator-open-drafts" onClick={() => onOpenDrafts(result.created.some((c) => c.sourceFilename.startsWith('aia-hub/media/')) ? 'media' : 'documents')} className="mt-1 rounded-lg border border-violet-300 px-3 py-1 font-semibold text-violet-700 hover:bg-violet-50">
                  დრაფტების ნახვა და დადასტურება
                </button>
              )}
            </>
          )}
          {result.skipped.length > 0 && <p className="text-slate-500">გამოტოვდა: {result.skipped.map((s) => `${s.source} (${s.reason})`).join('; ')}</p>}
          {result.failed.length > 0 && <p className="text-amber-700">ვერ წაიკითხა / ბმული არავალიდურია: {result.failed.map((f) => `${f.source} (${f.reason})`).join('; ')}</p>}
        </div>
      )}
    </section>
  );
}
