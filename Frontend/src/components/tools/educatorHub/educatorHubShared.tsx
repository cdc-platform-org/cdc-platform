/**
 * Shared pieces of the Educator Hub: tab ids and labels, DOCX/TXT/print
 * export (ExportBar), the usage meter, error-message extraction and the
 * form field class names used by every module.
 */
import { useState } from 'react';
import { markdownToDocxChildren, markdownToPlainText } from './markdownExport';
import { NotebookPen, FileText, ClipboardList, PenSquare, Puzzle, BookOpen, FolderKanban, Mail, Crown, Copy, Printer, FileDown, Layers, CalendarRange, FileSpreadsheet, MessageSquareText, FolderOpen } from 'lucide-react';

export type TabId = 'home' | 'test' | 'essays' | 'rubric' | 'grading' | 'sen' | 'lessonPlan' | 'bureaucracy' | 'parentReports' | 'certificates'
  | 'yearPlan' | 'complexTask' | 'worksheet' | 'journal' | 'materials';

// Every module is real generation (plus the My materials library).
export const REAL_TABS: { id: Exclude<TabId, 'home'>; icon: typeof FileText }[] = [
  { id: 'test', icon: FileText },
  { id: 'essays', icon: NotebookPen },
  { id: 'rubric', icon: ClipboardList },
  { id: 'grading', icon: PenSquare },
  { id: 'sen', icon: Puzzle },
  { id: 'lessonPlan', icon: BookOpen },
  { id: 'bureaucracy', icon: FolderKanban },
  { id: 'parentReports', icon: Mail },
  { id: 'certificates', icon: Crown },
  { id: 'yearPlan', icon: CalendarRange },
  { id: 'complexTask', icon: Layers },
  { id: 'worksheet', icon: FileSpreadsheet },
  { id: 'journal', icon: MessageSquareText },
  { id: 'materials', icon: FolderOpen },
];

// Modules grouped the way a teacher thinks about the work (EducatorHubNav):
// plan the year and lessons, create material, assess students, adapt for
// individual needs, and the library of everything saved.
export type ModuleId = Exclude<TabId, 'home'>;
export const HUB_GROUPS: { id: 'plan' | 'create' | 'assess' | 'adapt' | 'library'; labelKey: string; items: ModuleId[] }[] = [
  { id: 'plan', labelKey: 'navGroupPlan', items: ['yearPlan', 'lessonPlan', 'complexTask'] },
  { id: 'create', labelKey: 'navGroupCreate', items: ['test', 'worksheet', 'essays', 'bureaucracy', 'parentReports', 'certificates'] },
  { id: 'assess', labelKey: 'navGroupAssess', items: ['grading', 'rubric', 'journal'] },
  { id: 'adapt', labelKey: 'navGroupAdapt', items: ['sen'] },
  { id: 'library', labelKey: 'navGroupLibrary', items: ['materials'] },
];
export const MODULE_ICON = Object.fromEntries(REAL_TABS.map(tab => [tab.id, tab.icon])) as Record<ModuleId, typeof FileText>;

export const TAB_LABEL_KEY: Record<ModuleId, { key: string; fallback: string }> = {
  test: { key: 'tabTestGenerator', fallback: 'ტესტები' },
  essays: { key: 'tabEssays', fallback: 'წერითი დავალებები' },
  rubric: { key: 'tabRubric', fallback: 'რუბრიკები' },
  grading: { key: 'tabGrading', fallback: 'დავალებების გასწორება' },
  sen: { key: 'tabSen', fallback: 'დიფერენცირება & სსსმ' },
  lessonPlan: { key: 'tabLessonPlan', fallback: 'გაკვეთილის გეგმები' },
  bureaucracy: { key: 'tabBureaucracy', fallback: 'დოკუმენტაცია' },
  parentReports: { key: 'tabParentReports', fallback: 'მშობლის რეპორტები' },
  certificates: { key: 'tabCertificates', fallback: 'სერტიფიკატები' },
  yearPlan: { key: 'tabYearPlan', fallback: 'წლიური გეგმა' },
  complexTask: { key: 'tabComplexTask', fallback: 'კომპლექსური დავალება' },
  worksheet: { key: 'tabWorksheet', fallback: 'სამუშაო ფურცელი' },
  journal: { key: 'tabJournal', fallback: 'ჟურნალის კომენტარები' },
  materials: { key: 'tabMaterials', fallback: 'ჩემი მასალები' },
};

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Sections are AI Markdown: converted to real Word headings / lists / tables
// and to clean plain text (markdownExport.ts) instead of raw "###" markup.
// pageBreak: start that section on a new page (worksheet answer key).
export type ExportSection = { heading: string; body: string; pageBreak?: boolean };
export async function exportDocx(sections: ExportSection[], filename: string) {
  const { Document, Packer, Paragraph, HeadingLevel } = await import('docx');
  const children: any[] = [];
  for (const { heading, body, pageBreak } of sections) {
    children.push(new Paragraph({ text: heading, heading: HeadingLevel.TITLE, pageBreakBefore: !!pageBreak }));
    children.push(...(await markdownToDocxChildren(body)));
  }
  const doc = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(doc);
  downloadBlob(blob, filename);
}

export function exportTxt(sections: { heading: string; body: string }[], filename: string) {
  const text = sections.map(({ heading, body }) => `${heading}\n\n${markdownToPlainText(body)}`).join('\n\n---\n\n');
  downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), filename);
}

// axios deserializes error bodies as expected here (no blob responseType on
// any Educator Hub call) — same shape as this codebase's other AI-route
// error extraction (see media-studio.tsx's own extractErrorMessage).
// Backend messages are English; the teacher sees them through `t` (errUpload*,
// errRateLimit, errValidation…, all 9 locales) whenever the status or code is
// known, and the raw message only as a last resort.
export function extractErrorMessage(err: any, fallback: string, t?: (key: string) => string): { message: string; code?: string } {
  const status: number | undefined = err?.response?.status;
  const data = err?.response?.data;
  const code: string | undefined = data?.code;
  if (t) {
    if (status === 413) return { message: t('errUploadTooLarge'), code };
    if (status === 400 && typeof data?.message === 'string' && /allowed|Upload rejected/i.test(data.message)) return { message: t('errUploadType'), code };
    if (status === 429 && code !== 'QUOTA_EXCEEDED') return { message: t('errRateLimit'), code };
    if (status === 400 && (code === 'VALIDATION' || Array.isArray(data?.errors))) return { message: t('errValidation'), code };
    if (!err?.response) return { message: t('errNetwork'), code };
  }
  return { message: data?.message ?? fallback, code };
}

export function ExportBar({ t, sections, filenameBase, printAreaId }: { t: (k: string) => string; sections: ExportSection[]; filenameBase: string; printAreaId: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    await navigator.clipboard.writeText(sections.map((s) => `${s.heading}\n\n${s.body}`).join('\n\n---\n\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  // data-printing marks the area so print CSS can drop everything else from
  // layout (display:none), not just hide it, which used to leave blank pages.
  const handlePrint = () => {
    const area = document.getElementById(printAreaId);
    document.body.setAttribute('data-print-target', printAreaId);
    area?.setAttribute('data-printing', '');
    const cleanup = () => { area?.removeAttribute('data-printing'); window.removeEventListener('afterprint', cleanup); };
    window.addEventListener('afterprint', cleanup);
    window.print();
  };
  return (
    <div className="flex flex-wrap gap-2 mt-4">
      <button type="button" onClick={handleCopy} className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-none cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700">
        <Copy className="w-3.5 h-3.5" />
        {copied ? t('exportCopied') : t('exportCopy')}
      </button>
      <button type="button" onClick={() => exportDocx(sections, `${filenameBase}.docx`)} className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-none cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700">
        <FileDown className="w-3.5 h-3.5" />
        {t('exportDocx')}
      </button>
      <button type="button" onClick={() => exportTxt(sections, `${filenameBase}.txt`)} className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-none cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700">
        <FileDown className="w-3.5 h-3.5" />
        {t('exportTxt')}
      </button>
      <button type="button" onClick={handlePrint} className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-none cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700">
        <Printer className="w-3.5 h-3.5" />
        {t('exportPrint')}
      </button>
    </div>
  );
}

export function UsageMeter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));
  return (
    <div className="flex-1 min-w-[160px]">
      <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
        <span>{label}</span>
        <span>{used} / {limit}</span>
      </div>
      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <div className="h-full bg-gradient-to-r from-cyan-500 to-purple-600 rounded-full" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export const inputClass =
  'w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/40 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-500';

export const labelClass = 'block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5';

// Native <select> renders its <option> popup via the OS, outside the page's
// own light/dark styling — without an explicit color here, dark mode's
// light-on-dark <select> text can end up illegible (or invisible) against
// the option list's default background in some browsers.
export const optionClass = 'bg-white text-slate-900 dark:bg-slate-800 dark:text-white';
