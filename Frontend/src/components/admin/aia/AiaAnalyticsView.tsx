// Admin -> AIA -> Analytics: the Aia funnel (registered -> diagnostic -> syllabus -> exam -> certificate), DAU / WAU / MAU, the
// ka / en / other split and daily visitors, for a chosen date range, with a CSV export. Data: GET /api/admin/aia/analytics
// (Backend services/aia/analyticsReport.ts). The funnel counts people active in the range per step, it is not a cohort.
import { useCallback, useEffect, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { downloadAiaAnalyticsCsv, getAiaAnalytics, type AiaAnalytics } from '../../../services/adminAiaService';
import { downloadBlob } from '../qr-generator/qrExportUtils';
import { at } from '../../../i18n/admin';

const card = 'rounded-2xl border border-slate-700/70 bg-slate-900 p-5 text-slate-100 shadow-lg shadow-black/20';
const input = 'rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400';
const day = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => day(new Date(Date.now() - n * 86_400_000));

const STEP_LABEL: Record<AiaAnalytics['funnel'][number]['key'], string> = {
  registered: 'Registration', diagnostic: 'Diagnostic', syllabus: 'Syllabus', exam: 'Exam', certificate: 'Certificate',
};

export default function AiaAnalyticsView() {
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(daysAgo(0));
  const [data, setData] = useState<AiaAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const badRange = !from || !to || to < from;

  const load = useCallback(async () => {
    if (badRange) return;
    setLoading(true);
    setError(false);
    try { setData(await getAiaAnalytics(from, to)); } catch { setError(true); } finally { setLoading(false); }
  }, [from, to, badRange]);
  useEffect(() => { load(); }, [load]);

  const preset = (n: number) => { setFrom(daysAgo(n - 1)); setTo(daysAgo(0)); };
  const exportCsv = async () => {
    setExporting(true); setExportError(false);
    try { downloadBlob(await downloadAiaAnalyticsCsv(from, to), `aia-analytics-${from}_${to}.csv`); } catch { setExportError(true); } finally { setExporting(false); }
  };

  const top = data?.funnel[0]?.people ?? 0;
  const maxDaily = Math.max(1, ...(data?.daily.map((d) => d.visitors) ?? [1]));
  const empty = data && data.funnel.every((f) => f.people === 0) && data.daily.length === 0;

  return (
    <div className="max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-900">{at('AIA analytics')}</h1>
          <p className="mt-1 text-sm text-gray-600">{at('How people move through Aia: from registration to the certificate.')}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {[7, 30, 90].map((n) => <button key={n} type="button" onClick={() => preset(n)} className="rounded-md bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700">{n} {at('days')}</button>)}
          <label className="text-xs font-semibold text-gray-600">{at('From')}<input type="date" className={`${input} mt-1 block`} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="text-xs font-semibold text-gray-600">{at('To')}<input type="date" className={`${input} mt-1 block`} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
          <button type="button" onClick={exportCsv} disabled={exporting || badRange || !data} data-testid="aia-csv" className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-bold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50">
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}CSV
          </button>
        </div>
      </header>
      {badRange && <p role="alert" className="text-sm text-red-600">{at('Pick a valid date range.')}</p>}
      {exportError && <p role="alert" className="text-sm text-red-600">{at('Export failed. Please try again.')}</p>}

      {loading && !data ? <p className="text-sm text-gray-500" role="status">{at('Loading…')}</p> : null}
      {error && (
        <div role="alert" className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{at('Unable to load the analytics.')}</span>
          <button type="button" onClick={load} className="font-medium underline">{at('Retry')}</button>
        </div>
      )}

      {data && !error && (
        <>
          {empty && <p className="rounded-lg border border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-600">{at('No activity in this period yet.')}</p>}
          <section className={card} aria-label={at('Funnel')} data-testid="aia-funnel">
            <h2 className="text-base font-bold text-white">{at('Funnel')}</h2>
            <p className="mt-0.5 text-xs text-slate-400">{at('People who did each step inside the period (not a strict cohort).')}</p>
            <ol className="mt-4 space-y-3">
              {data.funnel.map((step, i) => {
                const prev = i === 0 ? null : data.funnel[i - 1].people;
                return (
                  <li key={step.key}>
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="font-semibold">{i + 1}. {at(STEP_LABEL[step.key])}</span>
                      <span className="font-mono">{step.people}{prev ? <span className="ml-2 text-xs text-slate-400">{Math.round((step.people / prev) * 100)}% {at('of previous step')}</span> : null}</span>
                    </div>
                    <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-fuchsia-500" style={{ width: `${top ? Math.min(100, (step.people / top) * 100) : 0}%` }} /></div>
                  </li>
                );
              })}
            </ol>
            <p className="mt-3 text-xs text-slate-400">{at('Passed the exam')}: {data.examPassed}</p>
          </section>

          <div className="grid gap-5 md:grid-cols-2">
            <section className={card} aria-label={at('Active visitors')}>
              <h2 className="text-base font-bold text-white">{at('Active visitors')}</h2>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
                {([['DAU', data.active.dau], ['WAU', data.active.wau], ['MAU', data.active.mau]] as const).map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-slate-950 p-3"><dt className="text-xs font-bold text-cyan-300">{k}</dt><dd className="mt-1 text-2xl font-black">{v}</dd></div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-slate-400">{at('Distinct visitors in the last 1 / 7 / 30 days up to the end date.')}</p>
            </section>
            <section className={card} aria-label={at('Languages')}>
              <h2 className="text-base font-bold text-white">{at('Languages')}</h2>
              <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
                {([['ka', data.languages.ka], ['en', data.languages.en], [at('other'), data.languages.other]] as const).map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-slate-950 p-3"><dt className="text-xs font-bold text-violet-300">{k}</dt><dd className="mt-1 text-2xl font-black">{v}</dd></div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-slate-400">{at('Visitors per site language in the period.')}</p>
            </section>
          </div>

          <section className={card} aria-label={at('Daily visitors')}>
            <h2 className="text-base font-bold text-white">{at('Daily visitors')}</h2>
            {data.daily.length === 0 ? <p className="mt-3 text-sm text-slate-400">{at('No visits recorded in this period.')}</p> : (
              <div className="mt-4 flex h-32 items-end gap-0.5" role="img" aria-label={at('Daily visitors')}>
                {data.daily.map((d) => <div key={d.day} title={`${d.day}: ${d.visitors}`} className="min-w-[3px] flex-1 rounded-t bg-gradient-to-t from-cyan-500 to-violet-500" style={{ height: `${Math.max(4, (d.visitors / maxDaily) * 100)}%` }} />)}
              </div>
            )}
          </section>
          <p className="text-xs text-gray-500">{at('QR scan statistics come in the next stage: QR codes link straight to their target, so scans cannot be counted yet.')}</p>
        </>
      )}
    </div>
  );
}
