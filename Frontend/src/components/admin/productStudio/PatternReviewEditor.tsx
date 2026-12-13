// Editable review panel of the Sewing Pattern Studio: everything the PDFs, the .zip and the store/Etsy listing will print
// (names, size chart, 0-to-finish guide, listing copy) can be changed here before "Regenerate" or "Publish".
// The state lives in PatternStudioTab; this component only edits a PatternContent value and reports changes.
import { Plus, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import type { Bi, PatternContent } from '../../../services/adminProductStudioService';

interface Props {
  content: PatternContent;
  onChange: (next: PatternContent) => void;
}

const inp = 'w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm';
const cmToIn = (cm: number) => (Math.round((cm / 2.54) * 10) / 10).toFixed(1);
const num = (v: string) => (Number.isFinite(Number(v)) && v !== '' ? Math.max(0, Number(v)) : 0);

function Section({ title, children, open = false }: { title: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details open={open} className="bg-white border border-gray-200 rounded-xl">
      <summary className="cursor-pointer select-none px-4 py-3 font-semibold text-sm text-gray-900">{title}</summary>
      <div className="px-4 pb-4 space-y-3">{children}</div>
    </details>
  );
}

// A list of bilingual lines (fabric advice, notions, cutting notes, numbered steps) with add / remove / reorder.
function BiList({ items, onChange, numbered = false, addLabel }: { items: Bi[]; onChange: (x: Bi[]) => void; numbered?: boolean; addLabel: string }) {
  const set = (i: number, patch: Partial<Bi>) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={i} className="grid grid-cols-[auto_1fr_auto] gap-2 items-start">
          <span className="text-xs text-gray-400 pt-2 w-6 text-right">{numbered ? `${i + 1}.` : '•'}</span>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <textarea aria-label={`EN ${i + 1}`} value={it.en} maxLength={1500} rows={numbered ? 4 : 2} onChange={(e) => set(i, { en: e.target.value })} className={inp} />
            <textarea aria-label={`KA ${i + 1}`} value={it.ka} maxLength={1800} rows={numbered ? 4 : 2} onChange={(e) => set(i, { ka: e.target.value })} className={inp} />
          </div>
          <div className="flex flex-col gap-1">
            <button type="button" aria-label="Move up" onClick={() => move(i, -1)} className="p-1 text-gray-500 hover:text-indigo-600"><ArrowUp className="w-3.5 h-3.5" /></button>
            <button type="button" aria-label="Move down" onClick={() => move(i, 1)} className="p-1 text-gray-500 hover:text-indigo-600"><ArrowDown className="w-3.5 h-3.5" /></button>
            <button type="button" aria-label="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))} className="p-1 text-gray-500 hover:text-red-600"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...items, { en: '', ka: '' }])} className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline">
        <Plus className="w-3.5 h-3.5" /> {addLabel}
      </button>
    </div>
  );
}

export default function PatternReviewEditor({ content, onChange }: Props) {
  const patch = (p: Partial<PatternContent>) => onChange({ ...content, ...p });
  const { sizeChart, guide, listing } = content;
  const setCell = (r: number, c: number, v: number) => patch({ sizeChart: { ...sizeChart, rows: sizeChart.rows.map((row, i) => (i === r ? { ...row, cm: row.cm.map((x, j) => (j === c ? v : x)) } : row)) } });

  return (
    <div className="space-y-3">
      <Section title="1 · პროდუქტი და ნაწილები · Product, brand & parts" open>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-xs text-gray-500">სახელი / Pattern name
            <input value={content.meta.title} maxLength={120} onChange={(e) => patch({ meta: { ...content.meta, title: e.target.value } })} className={inp} />
          </label>
          <label className="text-xs text-gray-500">ბრენდი / Brand or shop name
            <input value={content.meta.brand} maxLength={40} onChange={(e) => patch({ meta: { ...content.meta, brand: e.target.value } })} className={inp} />
          </label>
          <label className="text-xs text-gray-500">ფასი CDC (₾)
            <input type="number" min={0} step="0.5" value={listing.priceGel} onChange={(e) => patch({ listing: { ...listing, priceGel: num(e.target.value) } })} className={inp} />
          </label>
          <label className="text-xs text-gray-500">Etsy price (USD)
            <input type="number" min={0} step="0.01" value={listing.etsyUsd} onChange={(e) => patch({ listing: { ...listing, etsyUsd: num(e.target.value) } })} className={inp} />
          </label>
        </div>
        <p className="text-xs text-gray-500">კატეგორია: Printable sewing patterns (ფიქსირებულია). ნაწილების სახელები და ამოჭრის რაოდენობა გადადის ყველა PDF-ში.</p>
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-gray-500 text-left"><th className="py-1 pr-2">Piece (EN)</th><th className="pr-2">ნაწილი (KA)</th><th className="w-20">Cut ×</th></tr></thead>
            <tbody>
              {content.parts.map((p, i) => (
                <tr key={p.id}>
                  <td className="pr-2 py-1"><input aria-label={`part ${p.id} EN`} value={p.nameEn} maxLength={80} onChange={(e) => patch({ parts: content.parts.map((x, j) => (j === i ? { ...x, nameEn: e.target.value } : x)) })} className={inp} /></td>
                  <td className="pr-2"><input aria-label={`part ${p.id} KA`} value={p.nameKa} maxLength={100} onChange={(e) => patch({ parts: content.parts.map((x, j) => (j === i ? { ...x, nameKa: e.target.value } : x)) })} className={inp} /></td>
                  <td><input aria-label={`part ${p.id} count`} type="number" min={1} max={20} value={p.cutCount} onChange={(e) => patch({ parts: content.parts.map((x, j) => (j === i ? { ...x, cutCount: Math.min(20, Math.max(1, Math.round(num(e.target.value)) || 1)) } : x)) })} className={inp} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="2 · ზომების ცხრილი · Size chart (cm → inch is automatic)">
        <div className="overflow-auto">
          <table className="text-sm min-w-full">
            <thead>
              <tr className="text-xs text-gray-500 text-left">
                <th className="pr-2 w-20">Size</th>
                {sizeChart.columns.map((c, ci) => (
                  <th key={c.key + ci} className="pr-2 min-w-[110px] font-normal">
                    <input aria-label={`column ${ci} EN`} value={c.en} maxLength={30} onChange={(e) => patch({ sizeChart: { ...sizeChart, columns: sizeChart.columns.map((x, j) => (j === ci ? { ...x, en: e.target.value } : x)) } })} className={`${inp} mb-1`} />
                    <input aria-label={`column ${ci} KA`} value={c.ka} maxLength={40} onChange={(e) => patch({ sizeChart: { ...sizeChart, columns: sizeChart.columns.map((x, j) => (j === ci ? { ...x, ka: e.target.value } : x)) } })} className={inp} />
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {sizeChart.rows.map((r, ri) => (
                <tr key={ri}>
                  <td className="pr-2 py-1"><input aria-label={`size ${ri}`} value={r.size} maxLength={10} onChange={(e) => patch({ sizeChart: { ...sizeChart, rows: sizeChart.rows.map((x, j) => (j === ri ? { ...x, size: e.target.value } : x)) } })} className={inp} /></td>
                  {r.cm.map((v, ci) => (
                    <td key={ci} className="pr-2">
                      <div className="flex items-center gap-1">
                        <input aria-label={`cm ${ri} ${ci}`} type="number" min={0} step="0.1" value={v} onChange={(e) => setCell(ri, ci, num(e.target.value))} className={inp} />
                        <span className="text-xs text-gray-400 whitespace-nowrap">{cmToIn(v)} in</span>
                      </div>
                    </td>
                  ))}
                  <td><button type="button" aria-label="Remove row" onClick={() => patch({ sizeChart: { ...sizeChart, rows: sizeChart.rows.filter((_, j) => j !== ri) } })} disabled={sizeChart.rows.length <= 1} className="p-1 text-gray-500 hover:text-red-600 disabled:opacity-30"><Trash2 className="w-3.5 h-3.5" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" onClick={() => patch({ sizeChart: { ...sizeChart, rows: [...sizeChart.rows, { size: '', cm: sizeChart.columns.map(() => 0) }].slice(0, 20) } })} className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline">
          <Plus className="w-3.5 h-3.5" /> რიგის დამატება / Add row
        </button>
      </Section>

      <Section title="3 · შეკერვის გზამკვლევი 0-დან დასრულებამდე · 0-to-finish guide">
        <h4 className="text-xs font-semibold text-gray-700">ქსოვილი / Fabric recommendations</h4>
        <BiList items={guide.fabric.recommended} onChange={(x) => patch({ guide: { ...guide, fabric: { ...guide.fabric, recommended: x } } })} addLabel="Add fabric line" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <label className="text-xs text-gray-500">Stretch (EN, ცარიელი = არა ტრიკოტაჟი)
            <input value={guide.fabric.stretch?.en ?? ''} maxLength={1500} onChange={(e) => patch({ guide: { ...guide, fabric: { ...guide.fabric, stretch: e.target.value || guide.fabric.stretch?.ka ? { en: e.target.value, ka: guide.fabric.stretch?.ka ?? '' } : null } } })} className={inp} />
          </label>
          <label className="text-xs text-gray-500">გაჭიმვა (KA)
            <input value={guide.fabric.stretch?.ka ?? ''} maxLength={1800} onChange={(e) => patch({ guide: { ...guide, fabric: { ...guide.fabric, stretch: e.target.value || guide.fabric.stretch?.en ? { en: guide.fabric.stretch?.en ?? '', ka: e.target.value } : null } } })} className={inp} />
          </label>
        </div>
        <label className="text-xs text-gray-500 block">ქსოვილის სიგანე / Fabric width (cm)
          <input type="number" min={60} max={300} value={guide.fabric.widthCm} onChange={(e) => patch({ guide: { ...guide, fabric: { ...guide.fabric, widthCm: Math.min(300, Math.max(60, num(e.target.value) || 140)) } } })} className={`${inp} w-28`} />
        </label>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {guide.fabric.yardage.map((y, i) => (
            <label key={y.size + i} className="text-xs text-gray-500">{y.size} · m (= {y.yards.toFixed(1)} yd)
              <input aria-label={`yardage ${y.size}`} type="number" min={0} step="0.1" value={y.metres} onChange={(e) => { const m = num(e.target.value); patch({ guide: { ...guide, fabric: { ...guide.fabric, yardage: guide.fabric.yardage.map((x, j) => (j === i ? { ...x, metres: m, yards: Math.round((m / 0.9144) * 10) / 10 } : x)) } } }); }} className={inp} />
            </label>
          ))}
        </div>
        <h4 className="text-xs font-semibold text-gray-700 pt-2">ფურნიტურა და ინსტრუმენტები / Notions & tools</h4>
        <BiList items={guide.notions} onChange={(x) => patch({ guide: { ...guide, notions: x } })} addLabel="Add notion" />
        <h4 className="text-xs font-semibold text-gray-700 pt-2">ჭრა და ნაკერის დანამატი / Cutting & seam allowance</h4>
        <BiList items={guide.cutting} onChange={(x) => patch({ guide: { ...guide, cutting: x } })} addLabel="Add cutting note" />
        <h4 className="text-xs font-semibold text-gray-700 pt-2">ნაბიჯები / Step 1 → Finish</h4>
        <BiList numbered items={guide.steps} onChange={(x) => patch({ guide: { ...guide, steps: x } })} addLabel="Add step" />
      </Section>

      <Section title="4 · მარკეტისა და Etsy-ს ტექსტები · Store & Etsy listing copy">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-xs text-gray-500">CDC სათაური (KA)
            <input value={listing.titleKa} maxLength={200} onChange={(e) => patch({ listing: { ...listing, titleKa: e.target.value } })} className={inp} />
          </label>
          <label className="text-xs text-gray-500">Etsy / CDC title (EN) · {listing.titleEn.length}/140
            <input value={listing.titleEn} maxLength={140} onChange={(e) => patch({ listing: { ...listing, titleEn: e.target.value } })} className={inp} />
          </label>
        </div>
        <label className="text-xs text-gray-500 block">Etsy tags — one per line, up to 13 × 20 characters ({listing.tags.length}/13)
          <textarea rows={5} value={listing.tags.join('\n')} onChange={(e) => patch({ listing: { ...listing, tags: e.target.value.split('\n').map((t) => t.slice(0, 20)).slice(0, 13) } })} className={inp} />
        </label>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-xs text-gray-500">Description (EN)
            <textarea rows={10} value={listing.descriptionEn} maxLength={5000} onChange={(e) => patch({ listing: { ...listing, descriptionEn: e.target.value } })} className={inp} />
          </label>
          <label className="text-xs text-gray-500">აღწერა (KA)
            <textarea rows={10} value={listing.descriptionKa} maxLength={6000} onChange={(e) => patch({ listing: { ...listing, descriptionKa: e.target.value } })} className={inp} />
          </label>
        </div>
      </Section>
    </div>
  );
}
