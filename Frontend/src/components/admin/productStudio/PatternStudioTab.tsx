// Product & Etsy Studio — "საბეჭდი თარგების გენერატორი (AI Sewing Pattern Studio)" tab.
// Photo (+ size range, notes, brand) → graded vector pattern preview (SVG), A4 page count, parts list and listing copy; then
// download the full kit (.zip: A4 home-print PDF, A0 plotter PDF, SVG, cover sheet, Etsy listing + images) or publish it as a
// pending CDC Digital Market product. API: services/adminProductStudioService.ts; backend: Backend/src/services/sewingPattern/.
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, Loader2, Scissors, Send, Wand2 } from 'lucide-react';
import {
  GarmentType,
  PatternInput,
  PatternPreview,
  analyzePattern,
  downloadPatternKit,
  previewPattern,
  publishPattern,
  saveBlob,
  specToInput,
} from '../../../services/adminProductStudioService';

const GARMENTS: Array<{ key: GarmentType; ka: string; en: string }> = [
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
  { key: 'tote', ka: 'ჩანთა / აქსესუარი', en: 'Tote / accessory' },
];
const KIDS_SIZES = Array.from({ length: 12 }, (_, i) => `${i}Y`);
const ADULT_SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];

const errText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export default function PatternStudioTab() {
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [garment, setGarment] = useState<GarmentType>('tshirt');
  const [range, setRange] = useState<'kids-0-11' | 'adult-xs-3xl'>('kids-0-11');
  const [sizes, setSizes] = useState<string[]>(KIDS_SIZES);
  const [brand, setBrand] = useState('CDC Studio');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState<PatternPreview | null>(null);
  const [busy, setBusy] = useState<'preview' | 'kit' | 'publish' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [published, setPublished] = useState<string | null>(null);

  useEffect(() => {
    if (!photo) return setPhotoUrl(null);
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const all = range === 'kids-0-11' ? KIDS_SIZES : ADULT_SIZES;
  const input: PatternInput = useMemo(() => ({ garment, sizeRange: range, sizes, brand, title, styleNotes: notes }), [garment, range, sizes, brand, title, notes]);
  const svgSrc = preview ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.svg)}` : null;

  const changeRange = (r: 'kids-0-11' | 'adult-xs-3xl') => {
    setRange(r);
    setSizes(r === 'kids-0-11' ? KIDS_SIZES : ADULT_SIZES);
    setPreview(null);
  };

  const run = async (kind: 'preview' | 'kit' | 'publish') => {
    if (sizes.length < 2) return setError('აირჩიე მინიმუმ 2 ზომა / Pick at least 2 sizes.');
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      if (kind === 'preview') {
        // The photo is read once here; its answer (garment, notes) fills the form and the rest works from the editable spec.
        let current = input;
        if (photo) {
          const a = await analyzePattern(input, photo);
          setGarment(a.spec.garment);
          setNotes(a.spec.styleNotes);
          if (!title) setTitle(a.spec.title);
          current = { ...input, ...specToInput(a.spec), sizes, brand, title: title || a.spec.title };
          setNotice(a.fromPhoto ? 'ფოტო ამოცნობილია — შეამოწმე ტიპი და შენიშვნები.' : 'ფოტოს ამოცნობა ვერ მოხერხდა — გამოყენებულია შენი არჩევანი.');
          setPhoto(null);
        }
        setPreview(await previewPattern(current));
      } else if (kind === 'kit') {
        saveBlob(await downloadPatternKit(input), `${brand || 'pattern'}-${garment}-kit.zip`.replace(/\s+/g, '-'));
      } else {
        if (!window.confirm('შევქმნა პროდუქტი CDC მარკეტში? ის დამტკიცებას დაელოდება და საჯარო არ იქნება.')) return;
        const r = await publishPattern(input);
        setPublished(r.productId);
        setNotice(`პროდუქტი შეიქმნა (PENDING) · A4: ${r.a4Pages} გვერდი.`);
      }
    } catch (err) {
      setError(errText(err, 'ოპერაცია ვერ შესრულდა.'));
    } finally {
      setBusy(null);
    }
  };

  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => setNotice('დაკოპირდა.'));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
          <Scissors className="w-5 h-5 text-indigo-600" /> საბეჭდი თარგების გენერატორი · AI Sewing Pattern Studio
        </h2>
        <p className="text-sm text-gray-500 mt-1">
          ატვირთე სამოსის ფოტო, აირჩიე ზომების დიაპაზონი — მიიღებ დაგრადირებულ ვექტორულ თარგს (SVG + PDF), A4 სახლში დასაბეჭდ გვერდებს, A0 პლოტერის ფურცელს, ინსტრუქციის ფურცელს და Etsy/CDC კომპლექტს.
        </p>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {notice && <p className="text-sm text-emerald-700">{notice}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4 lg:col-span-1">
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
            <div className="flex gap-2 mb-2">
              {([['kids-0-11', '0–11 წელი · kids'], ['adult-xs-3xl', 'XS–3XL · adult']] as const).map(([k, label]) => (
                <button key={k} type="button" onClick={() => changeRange(k)} className={`px-3 py-1.5 rounded-lg border text-sm ${range === k ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-gray-300 text-gray-600'}`}>
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {all.map((s) => (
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
                <button type="button" disabled={!!busy} onClick={() => run('kit')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-indigo-300 text-indigo-700 text-sm font-medium hover:bg-indigo-50 disabled:opacity-50">
                  {busy === 'kit' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} ჩამოტვირთე კომპლექტი (.zip)
                </button>
                <button type="button" disabled={!!busy} onClick={() => run('publish')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50">
                  {busy === 'publish' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} გამოქვეყნება CDC მარკეტში (დამტკიცებამდე)
                </button>
                {published && (
                  <Link href={`/admin/products#product-${published}`} className="inline-flex items-center px-3 py-2 text-sm text-indigo-700 underline">
                    პროდუქტის გახსნა
                  </Link>
                )}
              </div>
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
              <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3 text-sm">
                <h3 className="font-semibold text-gray-900">Etsy + CDC ლისტინგი</h3>
                <div>
                  <div className="flex justify-between"><span className="text-xs text-gray-500">Title (EN)</span><button type="button" className="text-xs text-indigo-600" onClick={() => copy(preview.listing.titleEn)}>copy</button></div>
                  <p>{preview.listing.titleEn}</p>
                </div>
                <div>
                  <div className="flex justify-between"><span className="text-xs text-gray-500">Tags ({preview.listing.tags.length})</span><button type="button" className="text-xs text-indigo-600" onClick={() => copy(preview.listing.tags.join(', '))}>copy</button></div>
                  <p className="text-gray-700">{preview.listing.tags.join(', ')}</p>
                </div>
                <div>
                  <div className="flex justify-between"><span className="text-xs text-gray-500">Description (EN)</span><button type="button" className="text-xs text-indigo-600" onClick={() => copy(preview.listing.descriptionEn)}>copy</button></div>
                  <p className="whitespace-pre-line text-gray-700 max-h-40 overflow-auto">{preview.listing.descriptionEn}</p>
                </div>
                <div>
                  <div className="flex justify-between"><span className="text-xs text-gray-500">აღწერა (KA)</span><button type="button" className="text-xs text-indigo-600" onClick={() => copy(preview.listing.descriptionKa)}>copy</button></div>
                  <p className="whitespace-pre-line text-gray-700 max-h-40 overflow-auto">{preview.listing.descriptionKa}</p>
                </div>
                <p className="text-xs text-gray-500">ფასი: {preview.listing.pricing.cdcGel} ₾ (CDC) · ${preview.listing.pricing.etsyUsd} (Etsy)</p>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
