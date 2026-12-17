/** The everyday fields of a tool card: name, description, trial/price labels, link and cover. */
import Link from 'next/link';
import { ToolCatalogEntry } from '../../../types/siteContent';
import { AI_TOOL_TRIAL_DAYS } from '../../../config/aiToolOffer';
import { KnownTool, L, inputClass, labelClass } from './catalogData';
import CoverImageField from './CoverImageField';

type TextKey = 'titleKa' | 'titleEn' | 'descriptionKa' | 'descriptionEn' | 'badgeKa' | 'badgeEn' | 'pricingLabelKa' | 'pricingLabelEn';

export default function ToolQuickEdit({ entry, known, onChange }: { entry: ToolCatalogEntry; known?: KnownTool; onChange: (patch: Partial<ToolCatalogEntry>) => void }) {
  const field = (key: TextKey, label: string, multiline = false) => (
    <label className="block">
      <span className={labelClass}>{label}</span>
      {multiline ? (
        <textarea rows={2} value={entry[key] ?? ''} onChange={(e) => onChange({ [key]: e.target.value })} className={inputClass} />
      ) : (
        <input value={entry[key] ?? ''} onChange={(e) => onChange({ [key]: e.target.value })} className={inputClass} />
      )}
    </label>
  );
  const lessons = known?.group === 'learning';

  // These two cards have their own row; an empty field falls back to the shared "enterprise-ai" entry (utils/toolCatalog.ts).
  const sharedCard = known?.slug === 'chatbot-builder' || known?.slug === 'ai-agents';

  return (
    <div className="space-y-3">
      {sharedCard && (
        <p role="note" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {L('ამ ბარათს საკუთარი ჩანაწერი აქვს: აქ შევსებული ველი საიტზე გამოჩნდება, ცარიელი კი „Enterprise AI ასისტენტი“-დან აიღება. სტატუსით ამ ბარათის ცალკე დამალვა შეიძლება; „Enterprise AI“-ის დამალვა ორივე ბარათს მალავს.', 'This card has its own entry: a filled field shows on the site, an empty one comes from "Enterprise AI". Its status hides this card alone; hiding "Enterprise AI" hides both cards.')}
        </p>
      )}
      <div className="grid md:grid-cols-2 gap-2">
        {field('titleKa', L('სახელი საიტზე (KA)', 'Public name (KA)'))}
        {field('titleEn', L('სახელი საიტზე (EN)', 'Public name (EN)'))}
        {field('descriptionKa', L('აღწერა (KA)', 'Description (KA)'), true)}
        {field('descriptionEn', L('აღწერა (EN)', 'Description (EN)'), true)}
        {field('badgeKa', L('ბეჯი / საცდელი ეტიკეტი (KA)', 'Badge / trial label (KA)'))}
        {field('badgeEn', L('ბეჯი / საცდელი ეტიკეტი (EN)', 'Badge / trial label (EN)'))}
        {field('pricingLabelKa', L('ფასის ტექსტი (KA)', 'Price text (KA)'))}
        {field('pricingLabelEn', L('ფასის ტექსტი (EN)', 'Price text (EN)'))}
        <label className="block">
          <span className={labelClass}>{L('რიგი მაღაზიაში (მცირე რიცხვი — წინ; ცარიელი = 0)', 'Store order (lower comes first; empty = 0)')}</span>
          <input
            type="number"
            step={1}
            min={-999}
            max={999}
            value={entry.sortOrder ?? ''}
            onChange={(e) => {
              const n = Number.parseInt(e.target.value, 10);
              onChange({ sortOrder: Number.isFinite(n) ? Math.max(-999, Math.min(999, n)) : undefined });
            }}
            className={inputClass}
          />
        </label>
      </div>
      {known?.group !== 'free' && (
        <button
          type="button"
          onClick={() => onChange({
            badgeKa: `${lessons ? 'უფასო საცდელი გაკვეთილები' : 'უფასო საცდელი'} (${AI_TOOL_TRIAL_DAYS} დღე)`,
            badgeEn: `${lessons ? 'Free trial lessons' : 'Free trial'} (${AI_TOOL_TRIAL_DAYS} days)`,
          })}
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
        >
          {L('საცდელი პერიოდის ეტიკეტის ჩასმა', 'Insert the free-trial badge')}
        </button>
      )}
      {known ? (
        <p className="text-xs text-gray-500">
          {L('მარშრუტი (კოდშია ფიქსირებული):', 'Route (fixed in code):')} <Link href={known.route} className="font-medium text-indigo-600">{known.route}</Link>
        </p>
      ) : (
        <label className="block">
          <span className={labelClass}>{L('ღილაკის ბმული — /dashboard/... ან https://...', 'Button link — /dashboard/... or https://...')}</span>
          <input value={entry.linkUrl ?? ''} onChange={(e) => onChange({ linkUrl: e.target.value })} className={inputClass} placeholder="/dashboard/tools/my-tool" />
        </label>
      )}
      <CoverImageField value={entry.imageUrl} valueEn={entry.imageUrlEn} onChange={(imageUrl) => onChange({ imageUrl })} onChangeEn={(imageUrlEn) => onChange({ imageUrlEn })} bannerContext={{ titleKa: entry.titleKa, titleEn: entry.titleEn, descriptionKa: entry.descriptionKa, descriptionEn: entry.descriptionEn, badgeKa: entry.badgeKa, badgeEn: entry.badgeEn }} />
      <label className="block">
        <span className={labelClass}>
          {L('ტუტორიალის ვიდეოს ლინკი (YouTube, Vimeo, Bunny ან .mp4)', 'Tutorial video URL (YouTube, Vimeo, Bunny or .mp4)')}
        </span>
        <input
          type="url"
          value={entry.videoUrl ?? ''}
          onChange={(e) => onChange({ videoUrl: e.target.value })}
          placeholder="https://youtube.com/watch?v=..."
          className={inputClass}
        />
      </label>
    </div>
  );
}
