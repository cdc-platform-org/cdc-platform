// Pattern Studio — mode 2 "PDF თარგების ატვირთვა" (the mode switcher + credit fields are in PatternStudioTab.tsx).
// One or more existing PDF sewing patterns (A4, A0, plotter roll, mixed) → the server reports every page (size in mm,
// layout, A4 tile count) before anything is generated; then a ZIP (A4 home print at exact 1:1, full-size plotter file,
// assembly maps, optional print-shop adhesive guide, originals, listing assets) or a PENDING CDC store product.
// The PDFs are read on the server (pdf-lib), not in the browser: a check that fails shows the server's reason (which file,
// which page, what to do) and keeps "ZIP" / "Publish" locked until a check of exactly these files + settings succeeds.
// API: services/adminProductStudioService.ts (inspectPatternPdfs / downloadPdfImportKit / publishPdfImport);
// backend: Backend/src/routes/admin/adminPatternPdfImport.ts, services/sewingPattern/tileUploadedPdf.ts + pdfImportKit.ts.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Download, FileText, Loader2, RefreshCw, Send, Trash2 } from 'lucide-react';
import {
  Attribution,
  GarmentType,
  PDF_IMPORT_LIMITS,
  PdfImportFields,
  PdfImportInspection,
  PdfSheetMode,
  downloadPdfImportKit,
  formatBytes,
  inspectPatternPdfs,
  pdfImportErrorMessage,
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

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const MODE_TEXT: Record<PdfSheetMode, string> = {
  tiled: 'დაიყოფა A4-ებად',
  single: 'ეტევა ერთ A4-ზე',
  passthrough: 'A4 — უცვლელად',
  blank: 'ცარიელი — გამოტოვდება',
};
// Identifies one check: the files (name, size, modified time, order) and the settings it was made with.
const checkKey = (files: File[], margin: number, overlap: number) => `${files.map((f) => `${f.name}:${f.size}:${f.lastModified}`).join('|')}#${margin}#${overlap}`;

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
  const [checked, setChecked] = useState<{ key: string; data: PdfImportInspection } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [fileProblems, setFileProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState<'kit' | 'publish' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [published, setPublished] = useState<string | null>(null);
  const requestId = useRef(0);

  const totalBytes = files.reduce((s, f) => s + f.size, 0);
  const marginOk = Number.isFinite(margin) && margin >= 5 && margin <= 25;
  const overlapOk = Number.isFinite(overlap) && overlap >= 0 && overlap <= 30;
  const adhesiveOk = !adhesiveZones || overlap >= 5;
  // Results are tagged with the files + settings they were made for: only a check of exactly the current ones counts,
  // and "checking" simply means the current ones have neither a result nor an error yet.
  const key = checkKey(files, margin, overlap);
  const inspection = checked && checked.key === key ? checked.data : null;
  const inspectError = failed && failed.key === key ? failed.message : null;
  const inspecting = files.length > 0 && marginOk && overlapOk && !inspection && !inspectError;
  const ready = !!inspection && inspection.tilePages > 0 && adhesiveOk;
  const fields: PdfImportFields = { margin, overlap, adhesiveZones, title, titleKa, brand, garment, sizeRange, notes, attribution };

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const problems: string[] = [];
    const next = [...files];
    let total = totalBytes;
    for (const f of Array.from(list)) {
      if (!isPdf(f)) problems.push(`${f.name}: მხოლოდ PDF ფაილი`);
      else if (f.size === 0) problems.push(`${f.name}: ფაილი ცარიელია (0 B) — აირჩიე ლოკალური ასლი (ღრუბლოვანი placeholder ფაილი მონაცემს არ აგზავნის)`);
      else if (f.size > PDF_IMPORT_LIMITS.maxFileBytes) problems.push(`${f.name}: ${formatBytes(f.size)} — ზღვარია ${formatBytes(PDF_IMPORT_LIMITS.maxFileBytes)}`);
      else if (next.some((x) => x.name === f.name && x.size === f.size)) problems.push(`${f.name}: უკვე დამატებულია`);
      else if (next.length >= PDF_IMPORT_LIMITS.maxFiles) problems.push(`${f.name}: მაქსიმუმ ${PDF_IMPORT_LIMITS.maxFiles} ფაილი`);
      else if (total + f.size > PDF_IMPORT_LIMITS.maxTotalBytes) problems.push(`${f.name}: ჯამური ზომა აღემატება ${formatBytes(PDF_IMPORT_LIMITS.maxTotalBytes)}`);
      else {
        next.push(f);
        total += f.size;
      }
    }
    setFiles(next);
    setFileProblems(problems);
  };

  // Pages, sizes and tile counts come from the server as soon as files / margin / overlap change (debounced; a newer
  // request wins over a slower older one). The server also test-copies every page, so a file it cannot use fails here.
  useEffect(() => {
    if (!files.length || !marginOk || !overlapOk) return;
    const id = ++requestId.current;
    const thisKey = checkKey(files, margin, overlap);
    const timer = setTimeout(async () => {
      try {
        const r = await inspectPatternPdfs(files, { margin, overlap });
        if (id !== requestId.current) return;
        setChecked({ key: thisKey, data: r }); // the latest answer wins: a success clears an older error, and back
        setFailed(null);
      } catch (err) {
        const message = await pdfImportErrorMessage(err, 'PDF-ის შემოწმება ვერ მოხერხდა.');
        if (id !== requestId.current) return;
        setFailed({ key: thisKey, message });
        setChecked(null);
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [files, margin, overlap, marginOk, overlapOk, retry]);

  const run = async (kind: 'kit' | 'publish') => {
    if (!files.length) return setError('ჯერ ატვირთე მინიმუმ ერთი PDF.');
    if (!adhesiveOk) return setError('წებოვანი ზონებისთვის გადაფარვა მინიმუმ 5 მმ უნდა იყოს.');
    if (!ready) return setError('ჯერ დაელოდე PDF-ების წარმატებულ შემოწმებას.');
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
      setError(await pdfImportErrorMessage(err, 'ოპერაცია ვერ შესრულდა.'));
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
              PDF ფაილები / PDF patterns — მაქსიმუმ {PDF_IMPORT_LIMITS.maxFiles} ფაილი, თითო ≤ {formatBytes(PDF_IMPORT_LIMITS.maxFileBytes)}, ჯამში ≤ {formatBytes(PDF_IMPORT_LIMITS.maxTotalBytes)}
            </span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              multiple
              onChange={(e) => {
                addFiles(e.target.files); // copies the File objects before the reset below
                e.target.value = ''; // the same file can be picked again after removing it
              }}
              className="block w-full text-sm"
            />
          </label>
          {fileProblems.length > 0 && (
            <ul className="text-xs text-red-600 space-y-0.5">
              {fileProblems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {files.length > 0 && (
            <ul className="text-sm divide-y divide-gray-100 border border-gray-200 rounded-lg">
              {files.map((f, i) => (
                <li key={`${f.name}-${f.size}-${f.lastModified}`} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span className="truncate" title={f.name}>{i + 1}. {f.name}</span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0 text-xs text-gray-500">
                    <span title={`${f.size.toLocaleString()} bytes`}>{formatBytes(f.size)}</span>
                    {inspection?.files[i] && <span>· {inspection.files[i].pages} გვ.</span>}
                    <button type="button" aria-label={`წაშლა ${f.name}`} onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))} className="p-1 text-gray-400 hover:text-red-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </span>
                </li>
              ))}
              <li className="px-3 py-1.5 text-xs text-gray-500">
                {files.length} ფაილი · ჯამში {formatBytes(totalBytes)}
              </li>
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
                {inspecting && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-indigo-700">
                    <Loader2 className="w-4 h-4 animate-spin" /> მოწმდება…
                  </span>
                )}
              </div>
              {inspectError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span className="flex-1 break-words">{inspectError}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setFailed(null);
                      setRetry((n) => n + 1);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline shrink-0">
                    <RefreshCw className="w-3.5 h-3.5" /> თავიდან
                  </button>
                </div>
              )}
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
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={!!busy || !ready} onClick={() => run('kit')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">
              {busy === 'kit' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} PDF-ების გენერაცია & ZIP
            </button>
            <button type="button" disabled={!!busy || !ready} onClick={() => run('publish')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50">
              {busy === 'publish' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Publish to Store (PENDING)
            </button>
            {files.length > 0 && !ready && !busy && (
              <span className="text-xs text-gray-500">{inspecting ? 'ღილაკები გააქტიურდება შემოწმების შემდეგ.' : inspectError ? 'ჯერ გამოასწორე ფაილის პრობლემა.' : ''}</span>
            )}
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
