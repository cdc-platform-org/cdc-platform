import { useState, useEffect, useCallback, useRef, ChangeEvent } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Trash2, Pencil } from 'lucide-react';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import { ToolCatalogContent, ToolCatalogEntry, ToolCatalogStatus } from '../../src/types/siteContent';
import { getAdminSiteContent, updateSiteContent, uploadCmsImage } from '../../src/services/siteContentService';
import { isImageTooLarge, IMAGE_SIZE_ERROR } from '../../src/utils/imageUpload';
import { resolveBlogImageUrl } from '../../src/services/blogService';
import KaToEnButton from '../../src/components/admin/KaToEnButton';
import { parseVideoUrl } from '../../src/components/shared/VideoEmbed';

import { adminLocale, at } from '../../src/i18n/admin';
import { adminDict } from '../../src/data/adminDict';
import { findToolEntry } from '../../src/utils/toolCatalog';
import { PRODUCT_HIGHLIGHTS, HIGHLIGHT_LABELS } from '../../src/data/productCategories';
// The 4 real, live self-service SaaS tools this CMS currently covers (see
// marketplace/index.tsx's SAAS_TOOLS and tools.tsx's own cards for where
// these slugs are read) — pre-seeded here so an admin sees every real tool
// immediately rather than an empty list, but the array itself is fully
// admin-editable (add/remove) for whatever gets built next.
const KNOWN_TOOLS: { slug: string; route: string; name: string; statusWired: boolean; adminHref?: string }[] = [
  { slug: 'childrens-book', route: '/dashboard/tools/childrens-book', name: 'პერსონალური საბავშვო წიგნი', statusWired: true },
  { slug: 'media-studio', route: '/dashboard/tools/media-studio', name: 'AI ხმის და ვიდეოს სტუდია', statusWired: true },
  { slug: 'educator-hub', route: '/dashboard/tools/educator-hub', name: 'AI Educator VIP Hub', statusWired: true },
  { slug: 'course-mentor', route: '/dashboard/tools/course-mentor', name: 'პირადი დამხმარე მენტორი', statusWired: true },
  { slug: 'proctoring', route: '/dashboard/tools/proctored-exam', name: 'AI საპრაქტიკო გამოცდა', statusWired: true },
  { slug: 'english-tutor', route: '/dashboard/english-tutor', name: 'ინგლისური ენის მენტორი', statusWired: true, adminHref: '/admin/tutor' },
  { slug: 'smart-reader', route: '/#ai-tools', name: 'AI ჭკვიანი წამკითხველი (მაღაზიის ბარათი)', statusWired: true },
  { slug: 'coloring-pages', route: '/dashboard/tools/coloring-pages', name: 'AI გასაფერადებელი გვერდები', statusWired: true },
  { slug: 'cnc-dxf', route: '/dashboard/tools/cnc-dxf', name: 'ფოტო → CNC DXF', statusWired: true },
  { slug: 'qr-generator', route: '/tools/qr-generator', name: 'LEGO QR გენერატორი (უფასო)', statusWired: true },
  { slug: 'audio-studio', route: '/dashboard/tools/audio-studio', name: 'აუდიო და კარაოკე სტუდია (უფასო)', statusWired: true },
  { slug: 'design-studio', route: '/dashboard/tools/design-studio', name: 'Ps + Ai დიზაინის სტუდია', statusWired: true },
  // Listed so each AI tool gets its own instruction video (their card
  // text/status still comes from the 'enterprise-ai' entry / code).
  { slug: 'code-studio', route: '/dashboard/tools/code-studio', name: 'SQL & Frontend კოდის სტუდია', statusWired: false },
  { slug: 'chatbot-builder', route: '/dashboard/tools/chatbot-builder', name: 'AI ჩატბოტის კონსტრუქტორი (ინსტრუქციის ვიდეო)', statusWired: false },
  { slug: 'ai-agents', route: '/dashboard/ai-tools', name: 'ბიზნეს AI აგენტები (ინსტრუქციის ვიდეო)', statusWired: false },
  // /tools page cards that used to be hard-coded: text, bullets and cover
  // are editable; their visibility is still fixed in code.
  { slug: 'enterprise-ai', route: '/dashboard/tools/chatbot-builder', name: 'Enterprise AI ასისტენტი', statusWired: false },
  { slug: 'exam-screening', route: '/dashboard/tools/proctored-exam', name: 'AI გამოცდა კანდიდატებისთვის (ბიზნესი)', statusWired: false },
  { slug: 'cyber-sentinel', route: '/tools', name: 'Cyber Sentinel AI', statusWired: false },
  { slug: 'ag-saia', route: '/tools', name: 'AG-SAIA', statusWired: false },
];

const STATUS_OPTIONS: { value: ToolCatalogStatus; label: string }[] = [
  { value: 'ACTIVE', get label() { return at("Active"); } },
  { value: 'COMING_SOON', label: 'Coming Soon / მალე' },
  { value: 'DISABLED', get label() { return at("Disabled"); } },
  { value: 'ADMIN_ONLY', label: 'Admin only / მხოლოდ ადმინი (პირადი გამოყენება)' },
];

function emptyEntry(slug = ''): ToolCatalogEntry {
  return { slug, status: 'ACTIVE' };
}

const inputClass = 'w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500';
const labelClass = 'text-[11px] font-medium text-gray-500 mb-1 block';

function featuresToText(features?: string[]): string {
  return (features ?? []).join('\n');
}
function textToFeatures(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function ToolEntryEditor({
  entry,
  onChange,
  onRemove,
  highlight = false,
}: {
  entry: ToolCatalogEntry;
  onChange: (patch: Partial<ToolCatalogEntry>) => void;
  onRemove: () => void;
  highlight?: boolean;
}) {
  const known = KNOWN_TOOLS.find((k) => k.slug === entry.slug);

  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (isImageTooLarge(file)) {
      setImageUploadError(IMAGE_SIZE_ERROR.ka);
      return;
    }
    setUploadingImage(true);
    setImageUploadError(null);
    try {
      const url = await uploadCmsImage(file);
      onChange({ imageUrl: url });
    } catch (err: any) {
      setImageUploadError(err?.response?.data?.message ?? 'სურათის ატვირთვა ვერ მოხერხდა.');
    } finally {
      setUploadingImage(false);
    }
  };

  return (
    <div id={`tool-${entry.slug}`} className={`border rounded-xl p-4 space-y-3 scroll-mt-24 ${highlight ? 'border-indigo-400 ring-2 ring-indigo-200' : 'border-gray-200'}`}>
      {known ? (
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 pb-2">
          {/* Editable admin-only card name — saved with the rest of the
              catalog; clearing it falls back to the built-in name. */}
          <input
            value={entry.adminLabel ?? known.name}
            onChange={(e) => onChange({ adminLabel: e.target.value })}
            onBlur={(e) => {
              if (!e.target.value.trim()) onChange({ adminLabel: undefined });
            }}
            aria-label="შიდა სახელწოდება ადმინისთვის"
            title="შიდა სახელწოდება ადმინისთვის; საიტზე ნაჩვენები სახელი ქვემოთ იცვლება"
            className="min-w-0 flex-1 text-sm font-semibold text-gray-900 bg-transparent rounded-md border border-transparent px-1.5 py-0.5 -mx-1.5 hover:border-gray-300 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
          <Pencil className="w-3.5 h-3.5 text-gray-400 shrink-0" aria-hidden />
          {!known.statusWired && <span className="text-[11px] text-gray-400 shrink-0">სტატუსი ამ ბარათზე ჯერ არ მოქმედებს</span>}
        </div>
      ) : (
        <div className="border-b border-gray-100 pb-2">
          <input
            value={entry.adminLabel ?? (entry.titleKa || entry.titleEn || '')}
            onChange={(e) => onChange({ adminLabel: e.target.value })}
            onBlur={(e) => {
              if (!e.target.value.trim()) onChange({ adminLabel: undefined });
            }}
            placeholder="ახალი ხელსაწყო"
            aria-label="ბარათის სახელი"
            className="w-full text-sm font-semibold text-gray-900 bg-transparent rounded-md border border-transparent px-1.5 py-0.5 -mx-1.5 hover:border-gray-300 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
          <p className="text-[11px] text-gray-500 mt-0.5">
            ახალი ბარათი გამოჩნდება /tools გვერდზე, როცა შეავსებ სათაურს და დააჭერ „Save Changes“-ს. სტატუსი „Disabled“ მას დამალავს.
          </p>
        </div>
      )}
      {known?.adminHref && <Link href={known.adminHref} className="inline-flex text-sm font-semibold text-indigo-600">{at('Lessons and analytics')}</Link>}
      <div className="grid md:grid-cols-2 gap-2">
        <div>
          <label htmlFor={`title-ka-${entry.slug}`} className={labelClass}>{at('Public name (KA)')}</label>
          <input id={`title-ka-${entry.slug}`} value={entry.titleKa ?? ''} onChange={(e) => onChange({ titleKa: e.target.value })} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`title-en-${entry.slug}`} className={labelClass}>{at('Public name (EN)')}</label>
          <input id={`title-en-${entry.slug}`} value={entry.titleEn ?? ''} onChange={(e) => onChange({ titleEn: e.target.value })} className={inputClass} />
        </div>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex-1 min-w-[220px]">
          <label className={labelClass}>{at("Slug (matches the tool's card id — see tools.tsx / marketplace/index.tsx)")}</label>
          <input placeholder={at("e.g. educator-hub")} value={entry.slug} onChange={(e) => onChange({ slug: e.target.value })} className={inputClass} />
          {known && <p className="text-[11px] text-gray-400 mt-1">{at("Live route:")}{" "}{known.route}</p>}
        </div>
        <div>
          <label className={labelClass}>{at("Status")}</label>
          <select value={entry.status} onChange={(e) => onChange({ status: e.target.value as ToolCatalogStatus })} className={inputClass}>
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass}>მაღაზიაში მონიშვნა</label>
          <select value={entry.highlight ?? ''} onChange={(e) => onChange({ highlight: e.target.value || undefined })} className={inputClass}>
            <option value="">— არცერთი —</option>
            {PRODUCT_HIGHLIGHTS.map((h) => (
              <option key={h} value={h}>
                {HIGHLIGHT_LABELS[h].ka}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className={labelClass}>ქავერის ფოტო (Cover) — ჩანს ბარათზე /tools და /marketplace გვერდებზე. ცარიელი = ძველი ხატულა. რეკომენდებული ზომა 1600×1000</label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={entry.imageUrl ?? ''}
            onChange={(e) => onChange({ imageUrl: e.target.value })}
            className={`${inputClass} flex-1`}
            placeholder="https://... (leave empty for the default gradient/icon)"
          />
          <label className="shrink-0 inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-gray-300 text-sm font-medium text-gray-600 cursor-pointer hover:bg-gray-50">
            {uploadingImage ? 'იტვირთება…' : at("📁 Upload")}
            <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChange} className="hidden" disabled={uploadingImage} />
          </label>
        </div>
        {imageUploadError && <p className="text-[11px] text-red-600 mt-1.5">{imageUploadError}</p>}
        {entry.imageUrl && (
          <div className="mt-2 w-40 h-24 rounded-lg overflow-hidden border border-gray-200">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={resolveBlogImageUrl(entry.imageUrl)} alt="" className="w-full h-full object-cover" />
          </div>
        )}
      </div>

      <div>
        <label className={labelClass}>ვიდეო (არასავალდებულო) — YouTube, Vimeo ან .mp4 ბმული. თუ შევსებულია, ფოტოს ნაცვლად ვიდეო ჩანს ბარათზე და ხელსაწყოს გვერდის თავში</label>
        <input
          value={entry.videoUrl ?? ''}
          onChange={(e) => onChange({ videoUrl: e.target.value })}
          className={inputClass}
          placeholder="https://www.youtube.com/watch?v=..."
        />
        {entry.videoUrl?.trim() && !parseVideoUrl(entry.videoUrl.trim()) && (
          <p className="text-[11px] text-red-600 mt-1">ეს ბმული ვერ ვიცანი. ჩასვი YouTube, Vimeo ან .mp4 ფაილის ბმული, თორემ ვიდეო არ გამოჩნდება.</p>
        )}
      </div>

      <div>
        <label className={labelClass}>ვიდეო ინსტრუქცია (არასავალდებულო) — როგორ გამოვიყენოთ ხელსაწყო. მხოლოდ https: YouTube, Vimeo ან Bunny Stream (iframe.mediadelivery.net) ბმული. ჩანს ხელსაწყოს გვერდზე და ატვირთვის/შეყვანის ველთან ღილაკით „ვიდეო ინსტრუქცია“; ცარიელი = არ ჩანს</label>
        <input
          value={entry.instructionVideoUrl ?? ''}
          onChange={(e) => onChange({ instructionVideoUrl: e.target.value })}
          className={inputClass}
          placeholder="https://www.youtube.com/watch?v=..."
          data-testid={`instruction-video-${entry.slug}`}
        />
        {entry.instructionVideoUrl?.trim() && (!entry.instructionVideoUrl.trim().startsWith('https://') || !parseVideoUrl(entry.instructionVideoUrl.trim())) && (
          <p className="text-[11px] text-red-600 mt-1">ბმული უნდა იწყებოდეს https://-ით და იყოს YouTube, Vimeo ან Bunny Stream ვიდეო. ასეთი ბმული არ შეინახება.</p>
        )}
      </div>

      {!known && (
        <div>
          <label className={labelClass}>ღილაკის ბმული (Link) — სად გადავიდეს მომხმარებელი „გახსნა“ ღილაკზე. მაგ: /dashboard/tools/... ან https://...</label>
          <input value={entry.linkUrl ?? ''} onChange={(e) => onChange({ linkUrl: e.target.value })} className={inputClass} placeholder="/dashboard/tools/my-tool" />
        </div>
      )}

      <KaToEnButton
        pairs={[entry.titleKa, entry.subtitleKa, entry.badgeKa, entry.pricingLabelKa, entry.descriptionKa, ...(entry.featuresKa ?? [])].map((ka) => ({ ka }))}
        onTranslated={(v) => {
          const n = entry.featuresKa?.length ?? 0;
          const patch: Partial<ToolCatalogEntry> = {};
          if (v[0]) patch.titleEn = v[0];
          if (v[1]) patch.subtitleEn = v[1];
          if (v[2]) patch.badgeEn = v[2];
          if (v[3]) patch.pricingLabelEn = v[3];
          if (v[4]) patch.descriptionEn = v[4];
          if (n > 0) patch.featuresEn = v.slice(5, 5 + n).map((f, i) => f ?? entry.featuresEn?.[i] ?? '').filter(Boolean);
          onChange(patch);
        }}
      />

      <div className="grid md:grid-cols-2 gap-2">
        <div>
          <label className={labelClass}>{at("Subtitle (KA)")}</label>
          <input value={entry.subtitleKa ?? ''} onChange={(e) => onChange({ subtitleKa: e.target.value })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>{at("Subtitle (EN)")}</label>
          <input value={entry.subtitleEn ?? ''} onChange={(e) => onChange({ subtitleEn: e.target.value })} className={inputClass} />
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-2">
        <div>
          <label className={labelClass}>Badge (KA) — e.g. &quot;🎁 5-დღიანი უფასო პერიოდი&quot;, &quot;👑 VIP 29 ₾/თვე&quot;</label>
          <input value={entry.badgeKa ?? ''} onChange={(e) => onChange({ badgeKa: e.target.value })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>{at("Badge (EN)")}</label>
          <input value={entry.badgeEn ?? ''} onChange={(e) => onChange({ badgeEn: e.target.value })} className={inputClass} />
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-2">
        <div>
          <label className={labelClass}>Pricing label (KA) — e.g. &quot;29 ₾ / თვეში (3 დღე უფასოდ)&quot;</label>
          <input value={entry.pricingLabelKa ?? ''} onChange={(e) => onChange({ pricingLabelKa: e.target.value })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>{at("Pricing label (EN)")}</label>
          <input value={entry.pricingLabelEn ?? ''} onChange={(e) => onChange({ pricingLabelEn: e.target.value })} className={inputClass} />
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-2">
        <div>
          <label className={labelClass}>{at("Description (KA)")}</label>
          <textarea rows={2} value={entry.descriptionKa ?? ''} onChange={(e) => onChange({ descriptionKa: e.target.value })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>{at("Description (EN)")}</label>
          <textarea rows={2} value={entry.descriptionEn ?? ''} onChange={(e) => onChange({ descriptionEn: e.target.value })} className={inputClass} />
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-2">
        <div>
          <label className={labelClass}>{at("Feature bullets (KA) — one per line")}</label>
          <textarea rows={3} value={featuresToText(entry.featuresKa)} onChange={(e) => onChange({ featuresKa: textToFeatures(e.target.value) })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>{at("Feature bullets (EN) — one per line")}</label>
          <textarea rows={3} value={featuresToText(entry.featuresEn)} onChange={(e) => onChange({ featuresEn: textToFeatures(e.target.value) })} className={inputClass} />
        </div>
      </div>

      <button type="button" onClick={onRemove} className="inline-flex items-center gap-1 text-xs text-red-500 hover:text-red-700">
        <Trash2 className="w-3.5 h-3.5" />
        {at("Remove entry")}
      </button>
    </div>
  );
}

function ToolsCmsDashboard() {
  const router = useRouter();
  const nav = adminDict[adminLocale().startsWith('ka') ? 'ka' : 'en'].nav;
  const [content, setContent] = useState<ToolCatalogContent>({});
  // Stable React keys kept parallel to content.tools, so adding an entry at
  // the top doesn't hand every editor below it another entry's local state.
  const [keys, setKeys] = useState<number[]>([]);
  const nextKey = useRef(0);
  const [newKey, setNewKey] = useState<number | null>(null);
  const newEntryRef = useRef<HTMLDivElement>(null);
  const makeKeys = (n: number) => Array.from({ length: n }, () => nextKey.current++);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const row = await getAdminSiteContent<ToolCatalogContent>('tool-catalog');
      const loaded = row?.content?.tools ?? [];
      const existing = loaded.map(entry => entry.slug === 'english-tutor' ? findToolEntry(loaded, entry.slug)! : entry);
      // Seed any known tool slug that isn't in the saved content yet so an
      // admin always sees every live tool, even before this CMS has ever
      // been saved — the seeded rows are pure defaults (ACTIVE, no text
      // overrides) so saving immediately is a no-op for pages that read it.
      const missing = KNOWN_TOOLS.filter((k) => !existing.some((e) => e.slug === k.slug)).map((k) => emptyEntry(k.slug));
      setContent({ tools: [...existing, ...missing] });
      setKeys(makeKeys(existing.length + missing.length));
    } catch {
      setError(at("Could not load the tool catalog."));
      setContent({ tools: KNOWN_TOOLS.map((k) => emptyEntry(k.slug)) });
      setKeys(makeKeys(KNOWN_TOOLS.length));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (loading || typeof router.query.tool !== 'string') return;
    document.getElementById(`tool-${router.query.tool}`)?.scrollIntoView({ block: 'start' });
  }, [loading, router.query.tool]);

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await updateSiteContent('tool-catalog', content);
      setSaved(true);
    } catch {
      setError(at("Could not save changes."));
    } finally {
      setSaving(false);
    }
  };

  // New entries go to the TOP of the list (the list is long, so an entry
  // appended at the bottom looked like the button did nothing) and get a
  // unique slug so /tools can render them as their own card.
  const addEntry = () => {
    const key = nextKey.current++;
    const entry = emptyEntry(`tool-${Date.now().toString(36)}`);
    setContent({ ...content, tools: [entry, ...(content.tools ?? [])] });
    setKeys([key, ...keys]);
    setNewKey(key);
  };

  const removeEntry = (i: number) => {
    setContent({ ...content, tools: (content.tools ?? []).filter((_, idx) => idx !== i) });
    setKeys(keys.filter((_, idx) => idx !== i));
  };

  useEffect(() => {
    if (newKey !== null) newEntryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [newKey]);

  const updateEntry = (i: number, patch: Partial<ToolCatalogEntry>) => {
    const tools = [...(content.tools ?? [])];
    tools[i] = { ...tools[i], ...patch };
    setContent({ ...content, tools });
  };

  if (loading) {
    return <p className="text-sm text-gray-400">{at("Loading…")}</p>;
  }

  return (
    <>
      <Head>
        <title>{at('AI Tools | Admin')}</title>
      </Head>
      <div className="max-w-4xl">
        <div className="mb-8 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">{at('AI Tools')}</h1>
            <p className="text-sm text-gray-500 mt-1">
              აქ მართავ AI ინსტრუმენტების სახელებს, გარეგნობასა და შესაბამის პარამეტრებს. „სახელი საიტზე“ ცვლის მომხმარებლისთვის ნაჩვენებ დასახელებას; ბარათის ზედა შიდა სახელწოდება მხოლოდ ადმინისთვისაა. ცვლილების შემდეგ დააჭირე „Save Changes“.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {saved && <span className="text-xs font-medium text-emerald-600">{at("Saved ✓")}</span>}
            {error && <span className="text-xs font-medium text-red-600">{error}</span>}
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving ? at("Saving…") : at("Save Changes")}
            </button>
          </div>
        </div>

        <nav aria-label={at('Management and analytics')} className="mb-6 flex flex-wrap gap-2">
          {([
            ['/admin/tutor', 'tutor'], ['/admin/iako/profiles', 'iakoProfiles'], ['/admin/iako/usage', 'iakoUsage'],
            ['/admin/course-agent', 'courseAgent'], ['/admin/course-updates', 'courseUpdates'],
            ['/admin/product-agent', 'productAgent'], ['/admin/studio-pipeline', 'studioPipeline'],
            ['/admin/cyber-sentinel', 'cyberSentinel'], ['/admin/bot-knowledge', 'botKnowledge'],
            ['/admin/marketing', 'marketing'], ['/admin/marketing-planner', 'marketingPlanner'],
          ] as const).map(([href, key]) => <Link key={href} href={href} className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100">{nav[key]}</Link>)}
        </nav>
        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-sm text-gray-900">{at("Tools")}</h2>
            <button
              type="button"
              onClick={addEntry}
              className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              + ახალი ხელსაწყოს დამატება
            </button>
          </div>
          <div className="space-y-6">
            {(content.tools ?? []).map((entry, i) => (
              <div key={keys[i] ?? `i-${i}`} ref={keys[i] === newKey ? newEntryRef : undefined}>
                <ToolEntryEditor
                  entry={entry}
                  highlight={keys[i] === newKey}
                  onChange={(patch) => updateEntry(i, patch)}
                  onRemove={() => removeEntry(i)}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

export default function ToolsCmsPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <ToolsCmsDashboard />
      </AdminLayout>
    </AdminGuard>
  );
}
