// Pattern Studio — mode 1 "ფოტოდან თარგის აწყობა" (the mode switcher + credit fields are in PatternStudioTab.tsx).
// Photo (+ size range Kids / Women / Men, notes, brand) → graded vector pattern preview (SVG), A4 page count and an EDITABLE
// review panel (names, size chart, 0-to-finish guide, listing copy; PatternReviewEditor.tsx). "Regenerate PDFs & ZIP" and
// "Publish" always use the admin's edited values and the current credit (attribution).
// API: services/adminProductStudioService.ts; backend: Backend/src/services/sewingPattern/.
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, Loader2, RefreshCw, RotateCcw, Send, Wand2 } from 'lucide-react';
import PatternReviewEditor from './PatternReviewEditor';
import {
  Attribution,
  GarmentType,
  PatternContent,
  PatternInput,
  PatternPreview,
  PatternRange,
  SavedPattern,
  analyzePattern,
  downloadPatternKit,
  listSavedPatterns,
  loadSavedPattern,
  previewPattern,
  publishPattern,
  saveBlob,
  specToInput,
} from '../../../services/adminProductStudioService';

export const GARMENTS: Array<{ key: GarmentType; ka: string; en: string }> = [
  { key: 'tshirt', ka: 'მაისური', en: 'T-shirt' },
  { key: 'dress', ka: 'კაბა', en: 'Dress' },
  { key: 'skirt', ka: 'ქვედაბოლო', en: 'Skirt' },
  { key: 'hoodie', ka: 'ჰუდი ელვით', en: 'Zip-up hoodie' },
  { key: 'vest', ka: 'ჟილეტი', en: 'Vest' },
  { key: 'trousers', ka: 'შარვალი', en: 'Trousers' },
  { key: 'shorts', ka: 'შორტი', en: 'Shorts' },
  { key: 'apron', ka: 'წინსაფარი', en: 'Apron' },
  { key: 'jacket', ka: 'ქურთუკი', en: 'Jacket' },
  { key: 'shirt', ka: 'პერანგი', en: 'Shirt' },
  { key: 'hat', ka: 'ქუდი', en: 'Bucket hat' },
  { key: 'scarf', ka: 'შარფი', en: 'Scarf' },
  { key: 'sweatshirt', ka: 'სვიტშერტი', en: 'Sweatshirt' },
  { key: 'joggers', ka: 'ჯოგერი', en: 'Joggers' },
  { key: 'tracksuit', ka: 'სპორტული ორეული', en: 'Tracksuit / Sweatsuit set' },
  { key: 'tote', ka: 'ჩანთა / აქსესუარი', en: 'Tote / accessory' },
];
const KIDS_SIZES = ['0/3m', '3/6m', '6/9m', '9/12m', '12/18m', '18/24m', '2y', '3y', '4y', '5y', '6/7y', '7/8y', '8/9y', '9/10y', '10/11y'];
const SIZE_LISTS: Record<PatternRange, string[]> = {
  'kids-0-11': KIDS_SIZES,
  'adult-xs-3xl': ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'],
  'men-s-3xl': ['S', 'M', 'L', 'XL', '2XL', '3XL'],
};
const RANGES: Array<{ key: 'auto' | PatternRange; label: string }> = [
  { key: 'auto', label: 'ავტო ფოტოდან · auto' },
  { key: 'kids-0-11', label: 'ბავშვები · Kids 0–11y' },
  { key: 'adult-xs-3xl', label: 'ქალები · Women XS–3XL' },
  { key: 'men-s-3xl', label: 'მამაკაცები · Men S–3XL' },
];

const errText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

interface Props {
  attribution: Attribution;
  onAttributionLoaded?: (a: Attribution) => void; // a saved pattern brings its own credit back
}

export default function PatternPhotoMode({ attribution, onAttributionLoaded }: Props) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [garment, setGarment] = useState<GarmentType>('tshirt');
  const [range, setRange] = useState<'auto' | PatternRange>('auto');
  const [sizes, setSizes] = useState<string[]>(KIDS_SIZES);
  const [brand, setBrand] = useState('CDC Studio');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState<PatternPreview | null>(null);
  const [content, setContent] = useState<PatternContent | null>(null); // the admin's editable copy of the draft
  const [saved, setSaved] = useState<SavedPattern[]>([]);
  const [busy, setBusy] = useState<'preview' | 'refresh' | 'kit' | 'publish' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [published, setPublished] = useState<string | null>(null);

  useEffect(() => {
    listSavedPatterns().then(setSaved).catch(() => setSaved([]));
  }, []);

  useEffect(() => {
    if (!photo) return setPhotoUrl(null);
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const all = SIZE_LISTS[range === 'auto' ? 'kids-0-11' : range];
  const input: PatternInput = useMemo(() => ({ garment, sizeRange: range === 'auto' ? undefined : range, sizes: range === 'auto' ? undefined : sizes, brand, title, styleNotes: notes, attribution }), [garment, range, sizes, brand, title, notes, attribution]);
  // What every build/publish call sends: the server's resolved spec (range from the photo, sizes) plus the edited content;
  // the credit is always the one currently in the form.
  const builtInput: PatternInput = preview ? { ...specToInput(preview.spec), attribution } : input;
  const svgSrc = preview ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.svg)}` : null;

  const changeRange = (r: 'auto' | PatternRange) => {
    if (content && !window.confirm('ზომების დიაპაზონის შეცვლა თარგს თავიდან ააგებს და შენს რედაქტირებას წაშლის. გავაგრძელო?')) return;
    setRange(r);
    setSizes(SIZE_LISTS[r === 'auto' ? 'kids-0-11' : r]);
    setPreview(null);
    setContent(null);
  };

  const showPreview = (p: PatternPreview) => {
    setPreview(p);
    setContent(p.content);
    setRange(p.spec.range);
    setSizes(p.spec.sizes);
  };

  const run = async (kind: 'preview' | 'refresh' | 'kit' | 'publish') => {
    if (kind === 'preview' && sizes.length < 2 && range !== 'auto') return setError('აირჩიე მინიმუმ 2 ზომა / Pick at least 2 sizes.');
    if (kind === 'preview' && content && !window.confirm('თავიდან აგება AI-ს ახალ დრაფტს ჩატვირთავს და შენს რედაქტირებას წაშლის. გავაგრძელო?')) return;
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      if (kind === 'preview') {
        // The photo is read once here; its answer (garment, kids/women/men, notes) fills the form and the rest works from the editable spec.
        let current = input;
        if (photo) {
          const a = await analyzePattern(input, photo);
          setGarment(a.spec.garment);
          setNotes(a.spec.styleNotes);
          if (!title) setTitle(a.spec.title);
          current = { ...input, ...specToInput(a.spec), brand, title: title || a.spec.title };
          setNotice(a.fromPhoto ? `ფოტო ამოცნობილია (${a.spec.range === 'kids-0-11' ? 'ბავშვის' : a.spec.range === 'men-s-3xl' ? 'მამაკაცის' : 'ქალის'} ზომები) — შეამოწმე ტიპი და შენიშვნები.` : 'ფოტოს ამოცნობა ვერ მოხერხდა — გამოყენებულია შენი არჩევანი.');
          setPhoto(null);
        }
        showPreview(await previewPattern(current));
      } else if (kind === 'refresh') {
        showPreview(await previewPattern(builtInput, content));
        setNotice('თარგი განახლდა შენი რედაქტირებით.');
      } else if (kind === 'kit') {
        saveBlob(await downloadPatternKit(builtInput, content), `${content?.meta.brand || brand || 'pattern'}-${garment}-kit.zip`.replace(/\s+/g, '-'));
      } else {
        if (!window.confirm('შევქმნა პროდუქტი CDC მარკეტში შენი რედაქტირებული ტექსტებით? ის დამტკიცებას დაელოდება და საჯარო არ იქნება.')) return;
        const r = await publishPattern(builtInput, content);
        setPublished(r.productId);
        setNotice(`პროდუქტი შეიქმნა (PENDING) · A4: ${r.a4Pages} გვერდი.`);
        listSavedPatterns().then(setSaved).catch(() => undefined);
      }
    } catch (err) {
      setError(errText(err, 'ოპერაცია ვერ შესრულდა.'));
    } finally {
      setBusy(null);
    }
  };

  const loadSaved = async (productId: string) => {
    if (!productId) return;
    setBusy('refresh');
    setError(null);
    try {
      const src = await loadSavedPattern(productId);
      setGarment(src.spec.garment);
      setBrand(src.spec.brand);
      setTitle(src.spec.title);
      setNotes(src.spec.styleNotes);
      if (src.spec.attribution) onAttributionLoaded?.(src.spec.attribution);
      showPreview(await previewPattern(specToInput(src.spec), src.content));
      setNotice('შენახული თარგი ჩაიტვირთა — შეცვალე და გამოაქვეყნე ახალ (PENDING) პროდუქტად.');
    } catch (err) {
      setError(errText(err, 'შენახული თარგი ვერ ჩაიტვირთა.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-gray-500">
        ატვირთე სამოსის ფოტო, აირჩიე ზომების დიაპაზონი — მიიღებ დაგრადირებულ ვექტორულ თარგს (SVG + PDF), A4 სახლში დასაბეჭდ გვერდებს, A0 პლოტერის ფურცელს, ინსტრუქციას ინგლისურად და ქართულად (ცალ-ცალკე PDF) და Etsy/CDC კომპლექტს.
      </p>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {notice && <p className="text-sm text-emerald-700">{notice}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4 lg:col-span-1">
          {saved.length > 0 && (
            <label className="block text-sm">
              <span className="block text-xs text-gray-500 mb-1">შენახული თარგის რედაქტირება / Edit a saved pattern</span>
              <select defaultValue="" onChange={(e) => loadSaved(e.target.value)} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white">
                <option value="">— აირჩიე · choose —</option>
                {saved.map((x) => (
                  <option key={x.productId} value={x.productId}>{x.title}</option>
                ))}
              </select>
            </label>
          )}
          <label className="block text-sm">
            <span className="block text-xs text-gray-500 mb-1">სამოსის ფოტო / Reference photo (JPG, PNG, WebP · ≤ 10 MB)</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} className="block w-full text-sm" />
          </label>
          {photoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt="Reference" className="max-h-40 rounded-lg border border-gray-200" />
          )}
          <label className="block text-sm">
            <span className="block text-xs text-gray-500 mb-1">სამოსი / Garment {photo ? '(ფოტო განსაზღვრავს)' : ''}</span>
            <select value={garment} onChange={(e) => setGarment(e.target.value as GarmentType)} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white">
              {GARMENTS.map((g) => (
                <option key={g.key} value={g.key}>
                  {g.ka} · {g.en}
                </option>
              ))}
            </select>
          </label>
          <div className="text-sm">
            <span className="block text-xs text-gray-500 mb-1">ზომები / Size range</span>
            <div className="flex flex-wrap gap-2 mb-2">
              {RANGES.map(({ key: k, label }) => (
                <button key={k} type="button" onClick={() => changeRange(k)} className={`px-3 py-1.5 rounded-lg border text-sm ${range === k ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-gray-300 text-gray-600'}`}>
                  {label}
                </button>
              ))}
            </div>
            {range === 'auto' && <p className="text-xs text-gray-500 mb-2">ფოტო (ბავშვი / ქალი / მამაკაცი) თავად განსაზღვრავს დიაპაზონს; ფოტოს გარეშე = ბავშვები 0–11.</p>}
            <div className="flex flex-wrap gap-1.5">
              {range !== 'auto' && all.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={sizes.includes(s)}
                  onClick={() => setSizes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : all.filter((x) => cur.includes(x) || x === s)))}
                  className={`px-2 py-1 rounded border text-xs ${sizes.includes(s) ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-gray-300 text-gray-600'}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <label className="block text-sm">
            <span className="block text-xs text-gray-500 mb-1">ბრენდი / Brand or shop name</span>
            <input value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={40} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
            <span className="mt-1 flex gap-2">
              {['CDC Studio', 'Tailor.ge'].map((b) => (
                <button key={b} type="button" onClick={() => setBrand(b)} className="text-xs text-indigo-600 hover:underline">
                  {b}
                </button>
              ))}
            </span>
          </label>
          <label className="block text-sm">
            <span className="block text-xs text-gray-500 mb-1">სათაური / Title (არასავალდებულო)</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm">
            <span className="block text-xs text-gray-500 mb-1">სტილის შენიშვნები / Style notes</span>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={3} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          </label>
          <button type="button" disabled={!!busy} onClick={() => run('preview')} className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-medium disabled:opacity-50 hover:bg-indigo-700">
            {busy === 'preview' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />} {photo ? 'ამოვიცნო და ვაჩვენო თარგი' : 'თარგის წინასწარი ხედვა'}
          </button>
        </section>

        <section className="lg:col-span-2 space-y-4">
          {!preview && <div className="border border-dashed border-gray-300 rounded-xl p-10 text-center text-sm text-gray-500">თარგი აქ გამოჩნდება · the graded pattern appears here</div>}
          {preview && svgSrc && (
            <>
              <div className="bg-white border border-gray-200 rounded-xl p-3 overflow-auto max-h-[70vh]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={svgSrc} alt={preview.spec.title} className="w-full h-auto" />
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-gray-600">
                <span className="px-2 py-1 bg-gray-100 rounded">A4: {preview.a4.pages} გვერდი ({preview.a4.cols}×{preview.a4.rows})</span>
                <span className="px-2 py-1 bg-gray-100 rounded">A0 / რულონი: {Math.round(preview.sheetMm.w / 10)}×{Math.round(preview.sheetMm.h / 10)} სმ</span>
                <span className="px-2 py-1 bg-gray-100 rounded">ნაკერი {preview.spec.seamAllowanceMm} მმ · ბოლო {preview.spec.hemAllowanceMm} მმ</span>
                <span className="px-2 py-1 bg-gray-100 rounded">{preview.spec.sizes.length} ზომა</span>
              </div>
              <div className="flex flex-wrap gap-3">
                <button type="button" disabled={!!busy} onClick={() => run('refresh')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 text-gray-700 text-sm font-medium hover:bg-gray-50 disabled:opacity-50">
                  {busy === 'refresh' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} განახლება ჩემი რედაქტირებით
                </button>
                <button type="button" disabled={!!busy} onClick={() => run('kit')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-indigo-300 text-indigo-700 text-sm font-medium hover:bg-indigo-50 disabled:opacity-50">
                  {busy === 'kit' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Regenerate PDFs & ZIP
                </button>
                <button type="button" disabled={!!busy} onClick={() => run('publish')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50">
                  {busy === 'publish' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Publish to Store (PENDING)
                </button>
                <button type="button" disabled={!!busy || !preview} onClick={() => preview && window.confirm('დავაბრუნო AI-ს თავდაპირველი დრაფტი? შენი რედაქტირება წაიშლება.') && setContent(preview.defaults)} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-gray-600 text-sm hover:bg-gray-100 disabled:opacity-50">
                  <RotateCcw className="w-4 h-4" /> Reset to AI draft
                </button>
                {published && (
                  <Link href={`/admin/products#product-${published}`} className="inline-flex items-center px-3 py-2 text-sm text-indigo-700 underline">
                    პროდუქტის გახსნა
                  </Link>
                )}
              </div>
              {content && <PatternReviewEditor content={content} onChange={setContent} />}
              <div className="bg-white border border-gray-200 rounded-xl p-4">
                <h3 className="font-semibold text-gray-900 mb-2 text-sm">ნაწილები · Parts</h3>
                <ul className="text-sm text-gray-700 divide-y divide-gray-100">
                  {preview.pieces.map((p) => (
                    <li key={p.id} className="py-1.5 flex justify-between gap-3">
                      <span>{p.nameEn} · {p.nameKa}</span>
                      <span className="text-gray-500 text-xs">{p.cut.ka}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
