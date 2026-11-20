/**
 * Educator Hub: "My materials" — everything the teacher generated in any hub
 * module is saved automatically (Backend teacherMaterialService). Search,
 * filter by type, reopen and edit (year plans reopen as the editable table),
 * duplicate, delete, export to Word / TXT / print.
 * Also exports RecentMaterials for the hub's start view.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { FolderOpen, Search, Loader2, ArrowLeft, Copy, Trash2, Save, Check } from 'lucide-react';
import RichTextEditor from '../../../shared/RichTextEditor';
import {
  listMaterials, getMaterial, updateMaterial, duplicateMaterial, deleteMaterial, MATERIAL_TYPES,
  type Material, type MaterialSummary, type MaterialType,
} from '../../../../services/educatorToolsService';
import { ExportBar } from '../educatorHubShared';
import { YearPlanEditor, YearPlanPrint, yearPlanToMarkdown, type YearPlanRows } from './YearPlanTab';
import { readYearPlan, readWorksheet, type WorksheetContent } from './materialContent';
import WorksheetContentEditor from './WorksheetContentEditor';
import { inputClass, optionClass, type T } from './toolKit';

// dd.mm.yyyy: Intl's short month has no Georgian form in Chromium and
// rendered "2026 M11 20".
const dateFmt = (iso: string) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; };

function MaterialCard({ t, item, onOpen }: { t: T; item: MaterialSummary; onOpen: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onOpen(item.id)} data-testid="material-card"
      className="text-left rounded-2xl border border-cdc-border bg-cdc-surface p-4 hover:border-cdc-primary/50 hover:shadow-card transition">
      <span className="inline-block rounded-full bg-cdc-primary-soft px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-cdc-primary-ink">{t(`materialType_${item.type}`)}</span>
      <span className="mt-2 block text-sm font-black text-cdc-ink line-clamp-2">{item.title}</span>
      <span className="mt-1 block text-xs text-cdc-muted">{[item.subject, item.grade && `${t('toolsGrade')}: ${item.grade}`, dateFmt(item.updatedAt)].filter(Boolean).join(' · ')}</span>
    </button>
  );
}

export function RecentMaterials({ t, onOpen }: { t: T; onOpen: (id?: string) => void }) {
  const [items, setItems] = useState<MaterialSummary[] | null>(null);
  useEffect(() => { listMaterials().then(r => setItems(r.items.slice(0, 3))).catch(() => setItems([])); }, []);
  if (!items || items.length === 0) return null;
  return (
    <div className="mb-6" data-testid="recent-materials">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-black uppercase tracking-wider text-cdc-muted">{t('materialsRecent')}</p>
        <button type="button" onClick={() => onOpen()} className="inline-flex min-h-[44px] items-center text-xs font-bold text-cdc-primary-ink bg-transparent border-none cursor-pointer">{t('materialsSeeAll')}</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{items.map(item => <MaterialCard key={item.id} t={t} item={item} onOpen={onOpen} />)}</div>
    </div>
  );
}

function MaterialDetail({ t, id, onBack, onChanged }: { t: T; id: string; onBack: () => void; onChanged: (openId?: string) => void }) {
  const [material, setMaterial] = useState<Material | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [plan, setPlan] = useState<YearPlanRows | null>(null);
  const [worksheet, setWorksheet] = useState<WorksheetContent | null>(null);
  const [printKey, setPrintKey] = useState(true);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [dirty, setDirty] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    getMaterial(id).then(m => {
      setMaterial(m); setTitle(m.title); setBody(m.body); setPlan(m.type === 'YEAR_PLAN' ? readYearPlan(m) : null);
      setWorksheet(m.type === 'WORKSHEET' ? readWorksheet(m) : null); setDirty(false);
    }).catch(() => setState('error'));
  }, [id]);

  if (!material) return <p className="py-10 text-sm text-cdc-muted flex items-center gap-2">{state === 'error' ? t('genericError') : <><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('materialsLoading')}</>}</p>;

  const currentBody = plan ? yearPlanToMarkdown(t, { ...plan, title }) : worksheet ? `${worksheet.studentSheet}\n\n---\n\n${worksheet.answerKey}` : body;
  const save = async () => {
    setState('saving');
    try {
      await updateMaterial(id, { title: title.trim() || material.title, body: currentBody,
        ...(plan ? { content: { plan: { ...plan, title } } } : worksheet ? { content: { output: { ...worksheet, title } } } : {}) });
      setState('saved'); setDirty(false); onChanged();
    } catch { setState('error'); }
  };
  const duplicate = async () => {
    try { const copy = await duplicateMaterial(id, t('materialsCopySuffix')); onChanged(copy.id); } catch { setState('error'); }
  };
  const remove = async () => {
    try { await deleteMaterial(id); onChanged(); onBack(); } catch { setState('error'); }
  };
  const btn = 'inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold border-none cursor-pointer disabled:opacity-50';

  return (
    <div data-testid="material-detail">
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={onBack} className={`${btn} bg-slate-100 dark:bg-slate-800 text-cdc-ink`}><ArrowLeft className="w-3.5 h-3.5" aria-hidden />{t('materialsBack')}</button>
        <span className="rounded-full bg-cdc-primary-soft px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-cdc-primary-ink">{t(`materialType_${material.type}`)}</span>
        <span className="ml-auto flex flex-wrap gap-2">
          <button type="button" onClick={save} disabled={!dirty || state === 'saving'} className={`${btn} bg-cdc-primary text-white`}>
            {state === 'saving' ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : state === 'saved' && !dirty ? <Check className="w-3.5 h-3.5" aria-hidden /> : <Save className="w-3.5 h-3.5" aria-hidden />}
            {state === 'saved' && !dirty ? t('materialsSaved') : t('toolsSaveChanges')}
          </button>
          <button type="button" onClick={duplicate} className={`${btn} bg-slate-100 dark:bg-slate-800 text-cdc-ink`}><Copy className="w-3.5 h-3.5" aria-hidden />{t('materialsDuplicate')}</button>
          {confirmDelete ? (
            <>
              <button type="button" onClick={remove} className={`${btn} bg-rose-600 text-white`}><Trash2 className="w-3.5 h-3.5" aria-hidden />{t('materialsDeleteConfirm')}</button>
              <button type="button" onClick={() => setConfirmDelete(false)} className={`${btn} bg-slate-100 dark:bg-slate-800 text-cdc-ink`}>{t('materialsCancel')}</button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className={`${btn} bg-rose-50 dark:bg-rose-950/40 text-rose-700`}><Trash2 className="w-3.5 h-3.5" aria-hidden />{t('materialsDelete')}</button>
          )}
        </span>
      </div>
      {state === 'error' && <p role="alert" className="no-print mb-2 text-xs text-rose-600">{t('genericError')}</p>}
      {!plan && <input className={`${inputClass} no-print mb-3 font-black`} value={title} maxLength={200} onChange={e => { setTitle(e.target.value); setDirty(true); }} aria-label={t('materialsTitleLabel')} />}
      <div id={worksheet ? undefined : 'print-material'}>
        {plan ? (
          <>
            <YearPlanEditor t={t} plan={{ ...plan, title }} onChange={next => { setPlan(next); setTitle(next.title); setDirty(true); }} />
            <YearPlanPrint t={t} plan={{ ...plan, title }} />
          </>
        ) : worksheet ? (
          <WorksheetContentEditor t={t} value={worksheet} onChange={next => { setWorksheet(next); setDirty(true); }}
            printKey={printKey} onPrintKeyChange={setPrintKey} printAreaId="print-material" />
        ) : (
          <RichTextEditor value={body} onChange={v => { setBody(v); setDirty(true); }} rows={24} />
        )}
      </div>
      <div className="no-print"><ExportBar t={t} sections={worksheet
        ? [{ heading: title, body: worksheet.studentSheet }, ...(printKey ? [{ heading: t('worksheetAnswerKey'), body: worksheet.answerKey, pageBreak: true }] : [])]
        : [{ heading: title, body: currentBody }]} filenameBase="material" printAreaId="print-material" /></div>
    </div>
  );
}

export default function MaterialsTab({ t, initialOpenId }: { t: T; initialOpenId?: string | null }) {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [type, setType] = useState<MaterialType | ''>('');
  const [items, setItems] = useState<MaterialSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [openId, setOpenId] = useState<string | null>(initialOpenId ?? null);
  const requestId = useRef(0);

  // Debounce typing so every keystroke is not a request.
  useEffect(() => { const h = setTimeout(() => setQuery(q.trim()), 300); return () => clearTimeout(h); }, [q]);
  const load = useCallback(async (nextPage = 1) => {
    const currentRequest = ++requestId.current;
    setLoading(true); setError(false);
    try {
      const r = await listMaterials({ q: query, type, page: nextPage });
      if (currentRequest !== requestId.current) return;
      setItems(prev => (nextPage === 1 ? r.items : [...prev, ...r.items])); setTotal(r.total); setPage(nextPage);
    } catch { if (currentRequest === requestId.current) setError(true); }
    finally { if (currentRequest === requestId.current) setLoading(false); }
  }, [query, type]);
  useEffect(() => { load(1); }, [load]);

  if (openId) return <MaterialDetail key={openId} t={t} id={openId} onBack={() => { setOpenId(null); load(1); }} onChanged={next => { if (next) setOpenId(next); }} />;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 sm:p-6" data-testid="materials-tab">
      <h2 className="flex items-center gap-2 text-lg font-black text-cdc-ink"><FolderOpen className="w-5 h-5 text-cdc-primary-ink" aria-hidden />{t('materialsTitle')}</h2>
      <p className="mt-1 mb-4 text-sm text-cdc-muted">{t('materialsIntro')}</p>
      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-cdc-muted" aria-hidden />
          <input className={`${inputClass} pl-9`} value={q} onChange={e => setQ(e.target.value)} placeholder={t('materialsSearch')} aria-label={t('materialsSearch')} />
        </label>
        <select className={inputClass} value={type} onChange={e => setType(e.target.value as MaterialType | '')} aria-label={t('materialsFilter')}>
          <option className={optionClass} value="">{t('materialsAllTypes')}</option>
          {MATERIAL_TYPES.map(x => <option key={x} className={optionClass} value={x}>{t(`materialType_${x}`)}</option>)}
        </select>
      </div>
      {error && <p role="alert" className="text-xs text-rose-600 mb-3">{t('genericError')}</p>}
      {!loading && items.length === 0 && !error && <p className="py-8 text-center text-sm text-cdc-muted">{query || type ? t('materialsNoResults') : t('materialsEmpty')}</p>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{items.map(item => <MaterialCard key={item.id} t={t} item={item} onOpen={setOpenId} />)}</div>
      {loading && <p className="py-4 text-sm text-cdc-muted flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('materialsLoading')}</p>}
      {!loading && items.length < total && (
        <button type="button" onClick={() => load(page + 1)} className="mt-4 min-h-[44px] rounded-lg bg-slate-100 dark:bg-slate-800 px-4 py-2 text-xs font-bold border-none cursor-pointer">{t('materialsLoadMore')}</button>
      )}
    </div>
  );
}
