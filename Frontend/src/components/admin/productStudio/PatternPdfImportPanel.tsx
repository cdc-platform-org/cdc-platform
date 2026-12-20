// Pattern Studio — mode 2 "PDF თარგების ატვირთვა" (the mode switcher + credit fields are in PatternStudioTab.tsx).
// One or more existing PDF sewing patterns (A4, A0, plotter roll, mixed) → the server reports every page (size in mm,
// layout, A4 tile count) before anything is generated; then a ZIP (A4 home print at exact 1:1, full-size plotter file,
// assembly maps, optional print-shop adhesive guide, originals, listing assets) or a PENDING CDC store product.
// API: services/adminProductStudioService.ts (inspectPatternPdfs / downloadPdfImportKit / publishPdfImport);
// backend: Backend/src/routes/admin/adminPatternPdfImport.ts, services/sewingPattern/tileUploadedPdf.ts + pdfImportKit.ts.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Download, FileText, Loader2, Send, Trash2 } from 'lucide-react';
import {
  Attribution,
  GarmentType,
  PDF_IMPORT_LIMITS,
  PdfImportFields,
  PdfImportInspection,
  PdfSheetMode,
  blobErrorMessage,
  downloadPdfImportKit,
  inspectPatternPdfs,
  publishPdfImport,
  saveBlob,
} from '../../../services/adminProductStudioService';

export interface GarmentOption {
  key: GarmentType;
  ka: string;
  en: string;
}

interface Props {
  attribution: Attribution;
  garments: GarmentOption[];
}

const MB = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const MODE_TEXT: Record<PdfSheetMode, string> = {
  tiled: 'დაიყოფა A4-ებად',
  single: 'ეტევა ერთ A4-ზე',
  passthrough: 'A4 — უცვლელად',
  blank: 'ცარიელი — გამოტოვდება',
};

export default function PatternPdfImportPanel({ attribution, garments }: Props) {
  const [files, setFiles] = useState<File[]>([]);
  const [margin, setMargin] = useState(10);
  const [overlap, setOverlap] = useState(10);
  const [adhesiveZones, setAdhesiveZones] = useState(false);
  const [title, setTitle] = useState('');
  const [titleKa, setTitleKa] = useState('');
  const [brand, setBrand] = useState('');
  const [garment, setGarment] = useState<GarmentType | 'other'>('other');
  const [sizeRange, setSizeRange] = useState('');
  const [notes, setNotes] = useState('');
  const [inspection, setInspection] = useState<PdfImportInspection | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [busy, setBusy] = useState<'kit' | 'publish' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [published, setPublished] = useState<string | null>(null);
  const requestId = useRef(0);

  const totalBytes = files.reduce((s, f) => s + f.size, 0);
  const marginOk = margin >= 5 && margin <= 25;
  const overlapOk = overlap >= 0 && overlap <= 30;
  const adhesiveOk = !adhesiveZones || overlap >= 5;
  const fields: PdfImportFields = { margin, overlap, adhesiveZones, title, titleKa, brand, garment, sizeRange, notes, attribution };

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const problems: string[] = [];
    const next = [...files];
    let total = totalBytes;
    for (const f of Array.from(list)) {
      if (!isPdf(f)) problems.push(`${f.name}: მხოლოდ PDF ფაილი`);
      else if (f.size > PDF_IMPORT_LIMITS.maxFileBytes) problems.push(`${f.name}: ${MB(f.size)} — ზღვარია ${MB(PDF_IMPORT_LIMITS.maxFileBytes)}`);
      else if (next.some((x) => x.name === f.name && x.size === f.size)) problems.push(`${f.name}: უკვე დამატებულია`);
      else if (next.length >= PDF_IMPORT_LIMITS.maxFiles) problems.push(`${f.name}: მაქსიმუმ ${PDF_IMPORT_LIMITS.maxFiles} ფაილი`);
      else if (total + f.size > PDF_IMPORT_LIMITS.maxTotalBytes) problems.push(`${f.name}: ჯამური ზომა აღემატება ${MB(PDF_IMPORT_LIMITS.maxTotalBytes)}`);
      else {
        next.push(f);
        total += f.size;
      }
    }
    setFiles(next);
    setError(problems.length ? problems.join(' · ') : null);
  };

  // Pages, sizes and tile counts come from the server as soon as files / margin / overlap change (debounced; a newer
  // request wins over a slower older one).
  useEffect(() => {
    if (!files.length || !marginOk || !overlapOk) {
      setInspection(null);
      return;
    }
    const id = ++requestId.current;
    const timer = setTimeout(async () => {
      setInspecting(true);
      try {
        const r = await inspectPatternPdfs(files, { margin, overlap });
        if (id === requestId.current) {
          setInspection(r);
          setError(null);
        }
      } catch (err) {
        if (id === requestId.current) {
          setInspection(null);
          setError(await blobErrorMessage(err, 'PDF-ის წაკითხვა ვერ მოხერხდა.'));
        }
      } finally {
        if (id === requestId.current) setInspecting(false);
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [files, margin, overlap, marginOk, overlapOk]);

  const run = async (kind: 'kit' | 'publish') => {
    if (!files.length) return setError('ჯერ ატვირთე მინიმუმ ერთი PDF.');
    if (!adhesiveOk) return setError('წებოვანი ზონებისთვის გადაფარვა მინიმუმ 5 მმ უნდა იყოს.');
    if (kind === 'publish' && !window.confirm('შევქმნა პროდუქტი CDC მარკეტში ამ PDF-ებიდან? ის დამტკიცებას დაელოდება და საჯარო არ იქნება.')) return;
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      if (kind === 'kit') {
        const base = (title || files[0].name.replace(/\.pdf$/i, '') || 'pattern').replace(/[^\w.-]+/g, '-').slice(0, 60);
        saveBlob(await downloadPdfImportKit(files, fields), `${base}-pdf-kit.zip`);
        setNotice('ZIP მზადაა: A4 (1:1), პლოტერის ფაილი, ასაწყობი რუკები, ორიგინალები და ლისტინგი.');
      } else {
        const r = await publishPdfImport(files, fields);
        setPublished(r.productId);
        setNotice(`პროდუქტი შეიქმნა (PENDING) · A4: ${r.a4Pages} თარგის გვერდი, სულ ${r.totalPages}.`);
      }
    } catch (err) {
      setError(await blobErrorMessage(err, 'ოპერაცია ვერ შესრულდა.'));
    } finally {
      setBusy(null);
    }
  };

  const input = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm';
  return (
    <div className="space-y-6">
      <p className="text-sm text-gray-500">
        ატვირთე ერთი ან რამდენიმე მზა PDF თარგი (A4, A0, პლოტერის რულონი ან შერეული). თითოეული გვერდი იყოფა A4 ფურცლებად ზუსტ 1:1 მასშტაბში (გადაფარვით, მოსაჭრელი ხაზებითა და რომბებით); A4-ზე დატეული გვერდი ერთ ფურცლად რჩება. ორიგინალი ფაილები უცვლელად შედის ZIP-ში.
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {notice && <p className="text-sm text-emerald-700">{notice}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4 lg:col-span-1">
          <label className="block text-sm">
            <span className="block text-xs text-gray-500 mb-1">
              PDF ფაილები / PDF patterns (≤ {PDF_IMPORT_LIMITS.maxFiles} ფაილი · ≤ {MB(PDF_IMPORT_LIMITS.maxFileBytes)} თითო · ≤ {MB(PDF_IMPORT_LIMITS.maxTotalBytes)} ჯამში)
            </span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              multiple
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = ''; // the same file can be picked again after removing it
              }}
              className="block w-full text-sm"
            />
          </label>
          {files.length > 0 && (
            <ul className="text-sm divide-y divide-gray-100 border border-gray-200 rounded-lg">
              {files.map((f, i) => (
                <li key={`${f.name}-${f.size}`} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span className="truncate" title={f.name}>{i + 1}. {f.name}</span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0 text-xs text-gray-500">
                    {MB(f.size)}
                    {inspection?.files[i] && <span>· {inspection.files[i].pages} გვ.</span>}
                    <button type="button" aria-label={`წაშლა ${f.name}`} onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))} className="p-1 text-gray-400 hover:text-red-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </span>
                </li>
              ))}
              <li className="px-3 py-1.5 text-xs text-gray-500">ჯამში {MB(totalBytes)}</li>
            </ul>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="block text-xs text-gray-500 mb-1">ველი / Margin (მმ, 5–25)</span>
              <input type="number" min={5} max={25} value={margin} onChange={(e) => setMargin(Number(e.target.value))} className={`${input} ${marginOk ? '' : 'border-red-400'}`} />
            </label>
            <label className="block text-sm">
              <span className="block text-xs text-gray-500 mb-1">გადაფარვა / Overlap (მმ, 0–30)</span>
              <input type="number" min={0} max={30} value={overlap} onChange={(e) => setOverlap(Number(e.target.value))} className={`${input} ${overlapOk ? '' : 'border-red-400'}`} />
            </label>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={adhesiveZones} onChange={(e) => setAdhesiveZones(e.target.checked)} className="mt-1" />
            <span>
              სტამბის რეჟიმი: წებოვანი ზონები / Print-shop adhesive zones
              <span className="block text-xs text-gray-500">ცალკე „A4-adhesive-guide.pdf“ — სად მოთავსდეს kiss-cut წებოვანი ზოლები და კუთხეები. სახლის A4 ფაილი არ იცვლება.</span>
              {!adhesiveOk && <span className="block text-xs text-red-600">საჭიროა გადაფარვა ≥ 5 მმ.</span>}
            </span>
          </label>

          <label className="block text-sm">
            <span className="block text-xs text-gray-500 mb-1">სათაური / Title (EN, Etsy)</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Women's Wrap Dress" className={input} />
          </label>
          <label className="block text-sm">
            <span className="block text-xs text-gray-500 mb-1">სათაური ქართულად / Title (KA, CDC)</span>
            <input value={titleKa} onChange={(e) => setTitleKa(e.target.value)} maxLength={160} className={input} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="block text-xs text-gray-500 mb-1">სამოსი / Garment</span>
              <select value={garment} onChange={(e) => setGarment(e.target.value as GarmentType | 'other')} className={`${input} bg-white`}>
                <option value="other">სხვა · Other</option>
                {garments.map((g) => (
                  <option key={g.key} value={g.key}>{g.ka} · {g.en}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="block text-xs text-gray-500 mb-1">ზომები / Sizes</span>
              <input value={sizeRange} onChange={(e) => setSizeRange(e.target.value)} maxLength={60} placeholder="XS–3XL" className={input} />
            </label>
          </div>
          <label className="block text-sm">
            <span className="block text-xs text-gray-500 mb-1">ბრენდი / Brand (ცარიელი = {attribution.organization || 'Targo Mania'})</span>
            <input value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={40} className={input} />
          </label>
          <label className="block text-sm">
            <span className="block text-xs text-gray-500 mb-1">შენიშვნები / Notes (ლისტინგში)</span>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={3} className={input} />
          </label>
        </section>

        <section className="lg:col-span-2 space-y-4">
          {!files.length && <div className="border border-dashed border-gray-300 rounded-xl p-10 text-center text-sm text-gray-500">ატვირთე PDF — აქ გამოჩნდება გვერდები, ზომები მმ-ში და A4 ფურცლების რაოდენობა</div>}
          {files.length > 0 && (
            <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-semibold text-gray-900 text-sm">გვერდები · Detected pages</h3>
                {inspecting && <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />}
              </div>
              {inspection && (
                <>
                  <div className="flex flex-wrap gap-2 text-xs text-gray-700">
                    <span className="px-2 py-1 bg-indigo-50 text-indigo-700 rounded font-medium">A4 თარგის გვერდი: {inspection.tilePages}</span>
                    <span className="px-2 py-1 bg-gray-100 rounded">ასაწყობი რუკა: {inspection.mapPages}</span>
                    <span className="px-2 py-1 bg-gray-100 rounded">სულ A4 ფაილში: {inspection.totalPages} (1 საკონტროლო + თარგი + რუკები)</span>
                    <span className="px-2 py-1 bg-gray-100 rounded">ველი {inspection.margin} მმ · გადაფარვა {inspection.overlap} მმ · მასშტაბი 1:1</span>
                  </div>
                  <div className="overflow-auto max-h-[50vh]">
                    <table className="w-full text-xs">
                      <thead className="text-left text-gray-500 border-b border-gray-200">
                        <tr>
                          <th className="py-1.5 pr-2">ფაილი · გვ.</th>
                          <th className="py-1.5 pr-2">ზომა (მმ)</th>
                          <th className="py-1.5 pr-2">განლაგება</th>
                          <th className="py-1.5 pr-2 text-right">A4</th>
                          <th className="py-1.5 text-right">გვერდები</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {inspection.sheets.map((s) => (
                          <tr key={`${s.file}-${s.page}`} className={s.mode === 'blank' ? 'text-gray-400' : 'text-gray-800'}>
                            <td className="py-1.5 pr-2 max-w-[14rem] truncate" title={s.fileName}>{s.file}·{s.page} {s.fileName}</td>
                            <td className="py-1.5 pr-2 whitespace-nowrap">{s.wMm.toFixed(1)} × {s.hMm.toFixed(1)}{s.rotation ? ` ↻${s.rotation}°` : ''}</td>
                            <td className="py-1.5 pr-2">{MODE_TEXT[s.mode]}{s.mode === 'tiled' ? ` (${s.cols}×${s.rows})` : ''}</td>
                            <td className="py-1.5 pr-2 text-right">{s.tiles || '—'}</td>
                            <td className="py-1.5 text-right whitespace-nowrap">{s.firstPage === null || !s.tiles ? '—' : s.tiles === 1 ? s.firstPage : `${s.firstPage}–${s.firstPage + s.tiles - 1}`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={!!busy || !files.length || !inspection} onClick={() => run('kit')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">
              {busy === 'kit' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} PDF-ების გენერაცია & ZIP
            </button>
            <button type="button" disabled={!!busy || !files.length || !inspection} onClick={() => run('publish')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50">
              {busy === 'publish' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Publish to Store (PENDING)
            </button>
            {published && (
              <Link href={`/admin/products#product-${published}`} className="inline-flex items-center px-3 py-2 text-sm text-indigo-700 underline">
                პროდუქტის გახსნა
              </Link>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
