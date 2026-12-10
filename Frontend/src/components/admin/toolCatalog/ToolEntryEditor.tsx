/** Every field of one tool-catalog entry (the "all fields" view of a row; the quick fields are in ToolQuickEdit.tsx). */
import Link from 'next/link';
import { Trash2, Pencil } from 'lucide-react';
import { ToolCatalogEntry, ToolCatalogStatus } from '../../../types/siteContent';
import KaToEnButton from '../KaToEnButton';
import { parseVideoUrl } from '../../shared/VideoEmbed';
import { at } from '../../../i18n/admin';
import { PRODUCT_HIGHLIGHTS, HIGHLIGHT_LABELS } from '../../../data/productCategories';
import { KNOWN_TOOLS, STATUS_OPTIONS, inputClass, labelClass, featuresToText, textToFeatures } from './catalogData';
import CoverImageField from './CoverImageField';

export default function ToolEntryEditor({
  entry,
  onChange,
  onRemove,
}: {
  entry: ToolCatalogEntry;
  onChange: (patch: Partial<ToolCatalogEntry>) => void;
  onRemove: () => void;
}) {
  const known = KNOWN_TOOLS.find((k) => k.slug === entry.slug);

  return (
    <div className="space-y-3">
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

      <CoverImageField value={entry.imageUrl} valueEn={entry.imageUrlEn} onChange={(imageUrl) => onChange({ imageUrl })} onChangeEn={(imageUrlEn) => onChange({ imageUrlEn })} bannerContext={{ titleKa: entry.titleKa, titleEn: entry.titleEn, descriptionKa: entry.descriptionKa, descriptionEn: entry.descriptionEn, badgeKa: entry.badgeKa, badgeEn: entry.badgeEn }} />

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
