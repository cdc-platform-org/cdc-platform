/** Admin tool-catalog data: the tools the code knows about, their groups, status options and shared field styles. */
import { ToolCatalogEntry, ToolCatalogStatus } from '../../../types/siteContent';
import { adminLocale, at } from '../../../i18n/admin';

export type ToolGroup = 'learning' | 'creative' | 'business' | 'free' | 'custom';
export interface KnownTool { slug: string; group: ToolGroup; route: string; name: string; statusWired: boolean; adminHref?: string }

/** Copy that exists only on this screen: Georgian, or English for every other admin language. */
export const L = (ka: string, en: string) => (adminLocale().startsWith('ka') ? ka : en);

export const TOOL_GROUPS: { value: ToolGroup; readonly label: string }[] = [
  { value: 'learning', get label() { return L('სწავლა', 'Learning'); } },
  { value: 'creative', get label() { return L('შემოქმედება და დიზაინი', 'Creative & design'); } },
  { value: 'business', get label() { return L('ბიზნესი', 'Business'); } },
  { value: 'free', get label() { return L('სრულად უფასო', 'Fully free'); } },
  { value: 'custom', get label() { return L('ხელით დამატებული', 'Added by hand'); } },
];

// The 4 real, live self-service SaaS tools this CMS currently covers (see
// marketplace/index.tsx's SAAS_TOOLS and tools.tsx's own cards for where
// these slugs are read) — pre-seeded here so an admin sees every real tool
// immediately rather than an empty list, but the array itself is fully
// admin-editable (add/remove) for whatever gets built next.
export const KNOWN_TOOLS: KnownTool[] = [
  { slug: 'childrens-book', group: 'creative', route: '/dashboard/tools/childrens-book', name: 'პერსონალური საბავშვო წიგნი', statusWired: true },
  { slug: 'media-studio', group: 'creative', route: '/dashboard/tools/media-studio', name: 'AI ხმის და ვიდეოს სტუდია', statusWired: true },
  { slug: 'educator-hub', group: 'learning', route: '/dashboard/tools/educator-hub', name: 'AI Educator VIP Hub', statusWired: true },
  { slug: 'course-mentor', group: 'learning', route: '/dashboard/tools/course-mentor', name: 'პირადი დამხმარე მენტორი', statusWired: true },
  { slug: 'proctoring', group: 'learning', route: '/dashboard/tools/proctored-exam', name: 'AI საპრაქტიკო გამოცდა', statusWired: true },
  { slug: 'english-tutor', group: 'learning', route: '/dashboard/english-tutor', name: 'ინგლისური ენის მენტორი', statusWired: true, adminHref: '/admin/tutor' },
  { slug: 'smart-reader', group: 'learning', route: '/#ai-tools', name: 'AI ჭკვიანი წამკითხველი (მაღაზიის ბარათი)', statusWired: true },
  { slug: 'coloring-pages', group: 'creative', route: '/dashboard/tools/coloring-pages', name: 'AI გასაფერადებელი გვერდები', statusWired: true },
  { slug: 'cnc-dxf', group: 'creative', route: '/dashboard/tools/cnc-dxf', name: 'ფოტო → CNC DXF', statusWired: true },
  { slug: 'qr-generator', group: 'free', route: '/tools/qr-generator', name: 'LEGO QR გენერატორი (უფასო)', statusWired: true },
  { slug: 'audio-studio', group: 'free', route: '/dashboard/tools/audio-studio', name: 'აუდიო და კარაოკე სტუდია (უფასო)', statusWired: true },
  { slug: 'design-studio', group: 'creative', route: '/dashboard/tools/design-studio', name: 'Ps + Ai დიზაინის სტუდია', statusWired: true },
  // code-studio: listed for its instruction video. chatbot-builder / ai-agents: own store-card rows (status hides the card alone;
  // an empty text field falls back to 'enterprise-ai', see utils/toolCatalog.ts cardCatalogEntry).
  { slug: 'code-studio', group: 'learning', route: '/dashboard/tools/code-studio', name: 'SQL & Frontend კოდის სტუდია', statusWired: false },
  { slug: 'chatbot-builder', group: 'business', route: '/dashboard/tools/chatbot-builder', name: 'AI ჩატბოტის კონსტრუქტორი', statusWired: true },
  { slug: 'ai-agents', group: 'business', route: '/dashboard/ai-tools', name: 'AI აგენტები', statusWired: true },
  // /tools page cards that used to be hard-coded: text, bullets and cover
  // are editable; their visibility is still fixed in code.
  // Its status applies to both business store cards and their checkout (stricter status wins, utils/toolCatalog.ts).
  { slug: 'enterprise-ai', group: 'business', route: '/dashboard/tools/chatbot-builder', name: 'Enterprise AI ასისტენტი (ორივე ბიზნეს-ბარათი)', statusWired: true },
  { slug: 'exam-screening', group: 'business', route: '/dashboard/tools/proctored-exam', name: 'AI გამოცდა კანდიდატებისთვის (ბიზნესი)', statusWired: false },
  { slug: 'cyber-sentinel', group: 'business', route: '/tools', name: 'Cyber Sentinel AI', statusWired: false },
  { slug: 'ag-saia', group: 'business', route: '/tools', name: 'AG-SAIA', statusWired: false },
];

export const STATUS_OPTIONS: { value: ToolCatalogStatus; label: string }[] = [
  { value: 'ACTIVE', get label() { return at("Active"); } },
  { value: 'COMING_SOON', label: 'Coming Soon / მალე' },
  // Hidden: the card and new purchases go away; people who already paid keep their access until their period ends.
  { value: 'DISABLED', label: 'დამალული — გამომწერებს წვდომა რჩება / Hidden' },
  // Draft: only admins see the card, start a trial or buy (Backend services/marketplace/toolCatalogStatus.ts); tools mounted with
  // requireToolVisible also refuse non-admin API writes (middleware/toolVisibility.ts).
  { value: 'ADMIN_ONLY', label: 'Draft — მხოლოდ ადმინი / Admin only' },
];

export function emptyEntry(slug = ''): ToolCatalogEntry {
  return { slug, status: 'ACTIVE' };
}

export const inputClass = 'w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500';
export const labelClass = 'text-[11px] font-medium text-gray-500 mb-1 block';

export function featuresToText(features?: string[]): string {
  return (features ?? []).join('\n');
}
export function textToFeatures(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}
