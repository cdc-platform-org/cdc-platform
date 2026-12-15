// Book Studio KDP geometry calculator (Exports & KDP tab). Calls /api/admin/book-studio/kdp/calc — pure maths from
// Backend/src/services/bookStudio/kdp/kdpSpecs.ts, so the console and the future typesetter share one set of numbers.
import { useState } from 'react';
import { calcKdp, KdpCalc, PaperType, TrimPreset } from '../../services/bookStudioService';
import type { StudioCopy } from './copy';

export default function KdpCalculatorCard({ copy }: { copy: StudioCopy }) {
  const [trim, setTrim] = useState<TrimPreset>('6x9');
  const [paper, setPaper] = useState<PaperType>('white');
  const [pages, setPages] = useState(200);
  const [bleed, setBleed] = useState(false);
  const [result, setResult] = useState<KdpCalc | null>(null);
  const [error, setError] = useState('');

  async function run() {
    setError('');
    try {
      setResult(await calcKdp({ trim, pages, paper, bleed }));
    } catch (e) {
      setResult(null);
      const message = (e as { response?: { data?: { message?: string } } }).response?.data?.message;
      setError(message ?? copy.saveFailed);
    }
  }

  const inch = (n: number) => `${n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} in`;
  const input = 'rounded-lg border border-gray-300 px-2 py-1 text-sm';
  return (
    <section className="max-w-2xl space-y-3 rounded-xl border border-gray-200 bg-white p-4">
      <h2 className="text-lg font-semibold text-gray-900">{copy.kdp.heading}</h2>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <select className={input} value={trim} onChange={(e) => setTrim(e.target.value as TrimPreset)} aria-label="trim">{(['6x9', '5.5x8.5', '8.5x8.5', '8.5x11'] as TrimPreset[]).map((t) => <option key={t}>{t}</option>)}</select>
        <select className={input} value={paper} onChange={(e) => setPaper(e.target.value as PaperType)} aria-label="paper">{(['white', 'cream', 'premiumColor'] as PaperType[]).map((p) => <option key={p}>{p}</option>)}</select>
        <label className="flex items-center gap-1">{copy.kdp.pages}<input type="number" min={1} max={2000} className={`${input} w-24`} value={pages} onChange={(e) => setPages(Number(e.target.value))} /></label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={bleed} onChange={(e) => setBleed(e.target.checked)} />bleed</label>
        <button type="button" onClick={run} className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700">{copy.kdp.run}</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {result && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-gray-500">{copy.kdp.finalPages}</dt><dd>{result.finalPages}</dd>
          <dt className="text-gray-500">{copy.kdp.gutter}</dt><dd>{inch(result.gutterIn)}</dd>
          <dt className="text-gray-500">{copy.kdp.outer}</dt><dd>{inch(result.minOuterMarginIn)}</dd>
          <dt className="text-gray-500">{copy.kdp.page}</dt><dd>{inch(result.interiorPage.widthIn)} × {inch(result.interiorPage.heightIn)}</dd>
          <dt className="text-gray-500">{copy.kdp.spine}</dt><dd>{inch(result.cover.spineIn)}</dd>
          <dt className="text-gray-500">{copy.kdp.wrap}</dt><dd>{inch(result.cover.widthIn)} × {inch(result.cover.heightIn)}</dd>
          <dt className="text-gray-500">{copy.kdp.spineText}</dt><dd>{result.spineTextAllowed ? copy.kdp.yes : copy.kdp.no}</dd>
          <dt className="text-gray-500">{copy.kdp.barcode}</dt><dd>{inch(result.barcodeZone.xIn)}, {inch(result.barcodeZone.yIn)}</dd>
        </dl>
      )}
      <p className="text-xs text-gray-500">{copy.kdp.note}</p>
    </section>
  );
}
