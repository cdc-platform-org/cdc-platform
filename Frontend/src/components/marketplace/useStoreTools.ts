// The CDC-built AI tools shown in the Digital Store's "AI tools" section
// (pages/marketplace/index.tsx). They are NOT DigitalProduct rows (no file,
// no seller: they are live dashboard tools sold by monthly access), so they
// are a fixed list here. Text comes from each tool's own namespace or the
// defaults below, and the admin Tool Catalog CMS (pages/admin/tools.tsx)
// can override text, cover, status, store order and the "highlight" flag.
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { AudioLines, BookOpen, Crown, Mic, QrCode, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';
import { getSiteContent } from '../../services/siteContentService';
import { ToolCatalogContent, ToolCatalogEntry } from '../../types/siteContent';
import { cardCatalogEntry, isHiddenAdminOnly, overrideText, overrideList, resolveToolCoverUrl } from '../../utils/toolCatalog';
import { highlightRank } from '../../data/productCategories';
import { IMIAKO_OFFER_VARS } from '@/src/config/aiToolOffer';
import { QR_FREE_BASE_LABEL, QR_PROMO_DEFAULT_ENDS_AT, isQrPromoActive, qrPromoLabel } from '../../services/qrBillingService';

const STORE_TOOLS = [
  { id: 'ai-agents', href: '/dashboard/ai-tools', icon: Sparkles, accent: 'from-violet-500 to-cyan-600' },
  { id: 'chatbot-builder', href: '/dashboard/tools/chatbot-builder', icon: Sparkles, accent: 'from-indigo-500 to-purple-600' },
  { id: 'cnc-dxf', href: '/dashboard/tools/cnc-dxf', icon: Sparkles, accent: 'from-cyan-500 to-amber-500' },
  { id: 'coloring-pages', href: '/dashboard/tools/coloring-pages', icon: Sparkles, accent: 'from-emerald-500 to-cyan-600' },
  { id: 'design-studio', href: '/dashboard/tools/design-studio', icon: Sparkles, accent: 'from-sky-500 to-amber-500' },
  { id: 'english-tutor', href: '/dashboard/english-tutor', icon: BookOpen, accent: 'from-purple-500 to-cyan-600' },
  { id: 'educator-hub', href: '/dashboard/tools/educator-hub', icon: Crown, accent: 'from-amber-500 to-purple-600' },
  { id: 'media-studio', href: '/dashboard/tools/media-studio', icon: Mic, accent: 'from-cyan-500 to-purple-600' },
  { id: 'smart-reader', href: '/dashboard/tools/smart-reader', icon: BookOpen, accent: 'from-cyan-500 to-emerald-600' },
  // Free, runs entirely in the browser (no access state, no backend): see pages/dashboard/tools/audio-studio.tsx.
  { id: 'audio-studio', href: '/dashboard/tools/audio-studio', icon: AudioLines, accent: 'from-pink-500 to-purple-600' },
  // Opens the tool page, where billing lives (link codes free for good; photo, document, video and PDF codes 29 GEL / month or 249 GEL / year; every code free until 31 March 2027): the public face of the admin QR generator, see pages/tools/qr-generator.tsx.
  { id: 'qr-generator', href: '/tools/qr-generator', icon: QrCode, accent: 'from-cyan-500 to-violet-600' },
  // Self-service practice version, distinct from the Business-gated
  // candidate-screening system at /dashboard/ai-tools.
  { id: 'proctoring', href: '/dashboard/tools/proctored-exam', icon: ShieldCheck, accent: 'from-cyan-500 to-purple-600' },
  // Server-priced one-time purchase, linked into the dashboard wizard.
  { id: 'childrens-book', href: '/dashboard/tools/childrens-book', icon: BookOpen, accent: 'from-pink-500 to-purple-600' },
] as const;

type ToolId = (typeof STORE_TOOLS)[number]['id'];

// Free tools have no price, trial or access state, so their card is a plain "Open" link instead of AiToolSubscriptionActions
// (which looks the tool up in the paid-tool catalog and would show an error for it).
const FREE_STORE_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(['audio-studio', 'qr-generator']);

export interface StoreTool {
  id: ToolId;
  href: string;
  icon: LucideIcon;
  accent: string;
  title: string;
  desc: string;
  badge: string;
  features: string[];
  imageUrl?: string;
  comingSoon: boolean;
  free: boolean;
  highlight?: string;
  sortOrder: number;
}

export function useStoreTools(lang: 'ka' | 'en', viewerIsAdmin: boolean): { tools: StoreTool[]; loaded: boolean } {
  const { t } = useTranslation('marketplace');
  const { t: tEdu } = useTranslation('educatorHub');
  const { t: tm } = useTranslation('mediaStudio');
  const { t: th } = useTranslation('home');
  const { t: tCB } = useTranslation('childrensBook');
  const [catalog, setCatalog] = useState<ToolCatalogContent | null>(null);

  useEffect(() => {
    getSiteContent<ToolCatalogContent>('tool-catalog')
      .then((row) => setCatalog(row?.content ?? {}))
      .catch(() => setCatalog({}));
  }, []);

  const tools = useMemo(() => {
    const ka = lang === 'ka';
    const qrPromo = isQrPromoActive();
    const defaults: Record<ToolId, { title: string; desc: string; badge: string; features?: string[] }> = {
      'ai-agents': { title: ka ? 'AI აგენტები' : 'AI Agents', desc: ka ? 'კონტენტი, ანალიზი და AI ასისტენტი' : 'Content, analysis and AI assistance', badge: 'AI' },
      'chatbot-builder': { title: ka ? 'AI ჩატბოტის კონსტრუქტორი' : 'AI Chatbot Builder', desc: ka ? 'შექმენი და მართე საკუთარი ჩატბოტი' : 'Build and manage your own chatbot', badge: 'AI' },
      'cnc-dxf': { title: ka ? 'ფოტო → CNC DXF' : 'Photo to CNC DXF', desc: ka ? 'პორტრეტის ფოტოდან DXF ლაზერული ჭრისა და გრავირებისთვის' : 'Portrait photo to a DXF for laser cutting and engraving', badge: 'AI' },
      'coloring-pages': { title: ka ? 'AI გასაფერადებელი გვერდები' : 'AI Coloring Pages', desc: ka ? 'შექმენი დასაბეჭდი გასაფერადებელი გვერდები' : 'Create printable coloring pages', badge: 'AI' },
      'design-studio': {
        title: ka ? 'Ps + Ai დიზაინის სტუდია (2-in-1)' : 'Ps + Ai Design Studio (2-in-1)',
        desc: ka ? 'Photoshop-ისა და Illustrator-ის სიმულაციური სამუშაო გარემო — ფენები, ფილტრები, ვექტორი და PNG/SVG ექსპორტი' : 'Photoshop & Illustrator simulation workspace — layers, filters, vectors & PNG/SVG export',
        badge: 'Ps + Ai',
      },
      'english-tutor': { title: th('imiakoCardTitle'), desc: th('imiakoFeature1'), badge: th('imiakoBadgeFreeTrial', IMIAKO_OFFER_VARS) },
      'educator-hub': { title: tEdu('pageTitle'), desc: tEdu('pageSubtitle'), badge: tEdu('vipBadge') },
      'media-studio': { title: tm('catalogTitle'), desc: tm('catalogDesc'), badge: tm('catalogTag') },
      'smart-reader': {
        title: ka ? 'AI ჭკვიანი წამკითხველი' : 'AI Smart Reader',
        desc: ka ? 'ივარჯიშე კითხვასა და გამოთქმაში AI-ის პერსონალური დახმარებით.' : 'Practice reading and pronunciation with interactive AI guidance.',
        badge: ka ? 'AI ხელსაწყო' : 'AI tool',
      },
      'audio-studio': {
        title: ka ? 'აუდიო და კარაოკე სტუდია' : 'Audio & Karaoke Studio',
        desc: ka ? 'გაჭერი, შეცვალე ტონალობა და სიჩქარე, მოაშორე ვოკალი და გადმოწერე MP3/WAV — პირდაპირ ბრაუზერში.' : 'Cut, change key and speed, remove vocals and export MP3/WAV — right in your browser.',
        badge: ka ? 'უფასო' : 'Free',
      },
      'qr-generator': {
        title: ka ? 'LEGO QR გენერატორი' : 'LEGO QR Generator',
        desc: ka ? 'შექმენი წვრილი LEGO სტილის QR კოდი ნებისმიერი ბმულისთვის და გადმოწერე PNG ან SVG ფორმატში.' : 'Create a micro-LEGO style QR code for any link and download it as PNG or SVG.',
        // Freemium (services/qrPromo.ts): only link codes are always free; the promo badge is built from the default cutoff.
        badge: qrPromo ? qrPromoLabel(QR_PROMO_DEFAULT_ENDS_AT, ka ? 'ka' : 'en') : QR_FREE_BASE_LABEL[ka ? 'ka' : 'en'],
        features: ka
          ? ['ბმულის QR კოდები ყოველთვის უფასოა (დღეში 50 კოდამდე), შენი ლოგოთიც', 'Premium (29 ₾ / თვე ან 249 ₾ / წელი): ფოტოს, დოკუმენტის, ვიდეოსა და PDF-ის კოდები', 'Premium: cdc.org.ge წარწერისა და CDC ღილაკის გარეშე, მეტი საცავი', 'PNG და SVG გადმოწერა']
          : ['Link QR codes are always free (up to 50 codes a day), with your own logo too', 'Premium (29 GEL / month or 249 GEL / year): photo, document, video and PDF codes', 'Premium: no cdc.org.ge label or CDC button, more storage', 'PNG and SVG download'],
      },
      proctoring: { title: t('proctoringTitle'), desc: t('proctoringDesc'), badge: t('proctoringBadge') },
      'childrens-book': {
        title: ka ? 'პერსონალური საბავშვო წიგნი' : "Personalized Children's Book",
        desc: ka ? 'შექმენი უნიკალური ისტორია, სადაც შენი ბავშვი მთავარი გმირია.' : 'Create a unique story where your child is the main character.',
        badge: tCB('cardBadge'),
      },
    };

    const list: StoreTool[] = [];
    STORE_TOOLS.forEach((tool) => {
      // The two business cards read their own row, filled in from the shared "enterprise-ai" one (toolCatalog.ts).
      const cms: ToolCatalogEntry | undefined = cardCatalogEntry(catalog?.tools, tool.id);
      const toolStatus = String(cms?.status ?? '').toUpperCase(); if (toolStatus === 'DISABLED' || (!viewerIsAdmin && toolStatus === 'DRAFT') || isHiddenAdminOnly(catalog?.tools, tool.id, viewerIsAdmin)) return;
      const d = defaults[tool.id];
      // The QR card's badge and features come from the code (freemium rules, promo), so an older CMS text ("5 codes free") cannot contradict them.
      const promoCard = tool.id === 'qr-generator';
      list.push({
        ...tool,
        title: overrideText(d.title, ka ? cms?.titleKa : cms?.titleEn),
        desc: overrideText(d.desc, ka ? cms?.descriptionKa : cms?.descriptionEn),
        badge: promoCard ? d.badge : overrideText(d.badge, ka ? cms?.badgeKa : cms?.badgeEn),
        features: promoCard ? d.features ?? [] : overrideList(d.features ?? [], ka ? cms?.featuresKa : cms?.featuresEn),
        imageUrl: resolveToolCoverUrl(cms, lang),
        comingSoon: cms?.status === 'COMING_SOON',
        free: FREE_STORE_TOOLS.has(tool.id),
        highlight: cms?.highlight || undefined,
        sortOrder: Number.isFinite(cms?.sortOrder) ? Number(cms?.sortOrder) : 0,
      });
    });
    // Coming-soon tools last; then the admin's order number, then admin-flagged tools first. Array.prototype.sort is
    // stable, so the fixed order above is kept for tools with the same number and flag.
    return list.sort((a, b) => Number(a.comingSoon) - Number(b.comingSoon) || a.sortOrder - b.sortOrder || highlightRank(a.highlight) - highlightRank(b.highlight));
  }, [catalog, lang, viewerIsAdmin, t, tEdu, tm, th, tCB]);

  return { tools, loaded: catalog !== null };
}
