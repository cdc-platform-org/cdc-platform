/**
 * Admin sidebar data: every menu entry, the section each belongs to, the order of the sections and the "which entry is the current page" rule.
 * Used by AdminLayout.tsx (rendering, badges, search, collapsing). Labels live in data/adminDict.ts (nav, navSections; ka + en).
 * Adding an admin page = one entry here + its label in adminDict. Only the menu is grouped here: the page URLs themselves never move,
 * so no redirects are needed when an entry changes section.
 */
import {
  LayoutDashboard,
  Sheet,
  Users,
  Briefcase,
  Scale,
  GraduationCap,
  ShieldAlert,
  MessageSquare,
  PenTool,
  Image as ImageIcon,
  PanelTop,
  SlidersHorizontal,
  QrCode,
  Building2,
  ClipboardList,
  FileText,
  BarChart3,
  CreditCard,
  Landmark,
  Wallet,
  Percent,
  Lock,
  ShieldCheck,
  Tag,
  Gift,
  Award,
  UsersRound,
  Layers,
  BrainCircuit,
  Library,
  Bell,
  Mail,
  ShoppingBag,
  Bug,
  UserCheck,
  PlayCircle,
  Radar,
  Megaphone,
  ShieldBan,
  Star,
  Wrench,
  Sparkles,
  UserCog,
  KeyRound,
  Video,
  Bot,
  Gauge,
  Languages,
  Search,
  CalendarDays,
  Workflow,
  Nfc,
  ClipboardCheck,
} from 'lucide-react';
import type { adminDict } from '../../data/adminDict';
import type { AdminSidebarBadgeCounts, AdminSeenSection } from '../../services/adminPanelService';

// RED = action required (a queue only a human decision can clear — pending
// applications/verifications/waitlist signups). BLUE = new
// registrations/leads (informational, clears itself once the admin visits
// the section — see AdminSeenSection). YELLOW = moderation/review queue
// (published content waiting on a moderation decision).
export type BadgeColor = 'red' | 'blue' | 'yellow';
export const BADGE_COLOR_CLASS: Record<BadgeColor, string> = {
  red: 'bg-red-500 text-white',
  blue: 'bg-sky-500 text-white',
  yellow: 'bg-amber-400 text-slate-900',
};

export interface NavItem {
  href: string;
  labelKey: keyof typeof adminDict.en.nav;
  icon: typeof LayoutDashboard;
  tiers?: ('SUPER_ADMIN' | 'MANAGER' | 'MODERATOR')[]; // omit = visible to any admin-team member
  section: keyof typeof adminDict.en.navSections;
  // Shown in a fold under this entry (same section); top-level when the admin's tier cannot see that parent.
  parent?: string;
  // Pending-count badge sourced from GET /admin-panel/sidebar-badges — omit
  // for every nav item that has no "needs attention now" queue.
  badgeKey?: keyof AdminSidebarBadgeCounts;
  badgeColor?: BadgeColor; // defaults to 'red' when badgeKey is set
  // Set only for a BLUE (time-based "new since I last looked") badge —
  // visiting this href calls POST .../sidebar-badges/seen with this section
  // so the badge clears on the next poll. Omit for RED/YELLOW badges, which
  // are status-based and clear themselves once the underlying row is acted
  // on (no seen-state needed).
  seenSection?: AdminSeenSection;
}

// Grouped to mirror the public one-site menu (src/data/siteNavigation.ts):
// ციფრული კოლეჯი · ციფრული მარკეტი (AI tools live inside the store) ·
// დასაქმება · ფორუმი · ჩვენ შესახებ — plus the admin-only areas (people,
// finance, system). Every admin page that renders inside AdminLayout has
// exactly one entry here; nested pages (e.g. /admin/live-trainings/[id]/leads)
// highlight their parent entry. Money pages are SUPER_ADMIN-only, and the
// API enforces the same (Backend/src/middleware/moneyVisibility.ts).
export const NAV_ITEMS: NavItem[] = [
  // Home & analytics
  { href: '/admin', labelKey: 'dashboard', icon: LayoutDashboard, section: 'overview' },
  { href: '/admin/analytics', labelKey: 'analytics', icon: BarChart3, tiers: ['SUPER_ADMIN'], section: 'overview' },

  // RAG & knowledge centre (Aia): the knowledge base with its source-discovery agent, Aia analytics / settings / banners, platform assistants
  { href: '/admin/aia/knowledge', labelKey: 'aiaKnowledge', icon: Library, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aia' },
  { href: '/admin/iako/profiles', labelKey: 'iakoProfiles', icon: Bot, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aia' },
  { href: '/admin/iako/usage', parent: '/admin/iako/profiles', labelKey: 'iakoUsage', icon: Gauge, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aia' },
  { href: '/admin/aia/analytics', parent: '/admin/aia/settings', labelKey: 'aiaAnalytics', icon: BarChart3, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aia' },
  { href: '/admin/aia/settings', labelKey: 'aiaSettings', icon: SlidersHorizontal, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aia' },
  { href: '/admin/banners', parent: '/admin/aia/settings', labelKey: 'banners', icon: PanelTop, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aia' },
  { href: '/admin/qr-generator', parent: '/admin/aia/settings', labelKey: 'qrGenerator', icon: QrCode, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aia' },

  // Courses & agents: the college plus the agents that build, update and mentor courses
  { href: '/admin/courses', labelKey: 'courses', icon: GraduationCap, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'learning', badgeKey: 'newCourseEnrollments', badgeColor: 'blue', seenSection: 'courses' },
  { href: '/admin/course-moderation', parent: '/admin/courses', labelKey: 'courseModeration', icon: ClipboardList, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'learning', badgeKey: 'pendingCourseReviews', badgeColor: 'yellow' },
  { href: '/admin/course-agent', parent: '/admin/courses', labelKey: 'courseAgent', icon: Bot, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'learning' },
  { href: '/admin/course-updates', parent: '/admin/courses', labelKey: 'courseUpdates', icon: Bot, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'learning' },
  { href: '/admin/live-trainings', labelKey: 'liveTrainings', icon: Video, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'learning', badgeKey: 'newLiveTrainingLeads', badgeColor: 'blue', seenSection: 'liveTrainings' },
  { href: '/admin/assignments', parent: '/admin/courses', labelKey: 'assignments', icon: FileText, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'learning' },
  { href: '/admin/lecturer-grading', parent: '/admin/courses', labelKey: 'lecturerGrading', icon: ClipboardCheck, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'learning' },
  { href: '/admin/certificates/issue', parent: '/admin/courses', labelKey: 'certificates', icon: Award, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'learning' },
  { href: '/admin/mentorship', labelKey: 'mentorship', icon: GraduationCap, section: 'learning' },
  { href: '/admin/tutorials', parent: '/admin/mentorship', labelKey: 'tutorials', icon: PlayCircle, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'learning' },
  { href: '/admin/tutor', parent: '/admin/mentorship', labelKey: 'tutor', icon: BrainCircuit, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'learning' },

  // AI tools & marketplace: tools, automation agents, products and listings
  { href: '/admin/tools', labelKey: 'toolsCms', icon: Wrench, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aiTools' },
  { href: '/admin/ecosystem-tools', parent: '/admin/tools', labelKey: 'ecosystemTools', icon: KeyRound, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aiTools' },
  { href: '/admin/office-tutor', parent: '/admin/tools', labelKey: 'officeTutor', icon: Sheet, tiers: ['SUPER_ADMIN'], section: 'aiTools' },
  { href: '/admin/product-agent', parent: '/admin/products', labelKey: 'productAgent', icon: Bot, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aiTools' },
  { href: '/admin/studio-pipeline', parent: '/admin/tools', labelKey: 'studioPipeline', icon: Workflow, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aiTools' },
  { href: '/admin/cyber-sentinel', parent: '/admin/tools', labelKey: 'cyberSentinel', icon: Bug, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aiTools', badgeKey: 'waitlistEntries', seenSection: 'waitlist' },
  { href: '/admin/products', labelKey: 'products', icon: ShoppingBag, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aiTools', badgeKey: 'pendingProducts' },
  { href: '/admin/product-reviews', parent: '/admin/products', labelKey: 'productReviews', icon: Star, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aiTools' },
  { href: '/admin/etsy-access', parent: '/admin/products', labelKey: 'etsyAccess', icon: ShieldCheck, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aiTools' },
  { href: '/admin/access-pdf', parent: '/admin/products', labelKey: 'accessPdf', icon: FileText, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'aiTools' },

  // Site content, CMS & marketing
  { href: '/admin/cms/homepage', labelKey: 'cms', icon: PenTool, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'content' },
  { href: '/admin/cms/about', parent: '/admin/cms/homepage', labelKey: 'aboutCms', icon: FileText, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'content' },
  { href: '/admin/team-trainers', parent: '/admin/cms/homepage', labelKey: 'teamTrainers', icon: UsersRound, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'content' },
  { href: '/admin/success-stories', parent: '/admin/cms/homepage', labelKey: 'successStories', icon: Award, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'content' },
  { href: '/admin/projects', parent: '/admin/cms/homepage', labelKey: 'projects', icon: Sparkles, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'content' },
  { href: '/admin/cms/gallery', parent: '/admin/cms/homepage', labelKey: 'gallery', icon: ImageIcon, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'content' },
  { href: '/admin/cms/agency', parent: '/admin/cms/homepage', labelKey: 'agencyCms', icon: Building2, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'content' },
  { href: '/admin/studio-cases', parent: '/admin/cms/homepage', labelKey: 'studioCases', icon: Layers, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'content' },
  { href: '/admin/blog', labelKey: 'blog', icon: FileText, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'content' },
  { href: '/admin/marketing', labelKey: 'marketing', icon: Megaphone, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'content' },
  { href: '/admin/marketing-planner', parent: '/admin/marketing', labelKey: 'marketingPlanner', icon: CalendarDays, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'content' },

  // Users, access & settings (incl. verifications, admin team, translation status)
  { href: '/admin/mentor-applications', parent: '/admin/companies', labelKey: 'mentorApplications', icon: UserCheck, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'people', badgeKey: 'pendingMentorApplications' },
  { href: '/admin/companies', labelKey: 'companies', icon: ShieldCheck, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'people', badgeKey: 'businessVerifications' },
  { href: '/admin/candidate-verifications', parent: '/admin/companies', labelKey: 'candidateVerifications', icon: UserCheck, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'people' },
  { href: '/admin/users', labelKey: 'users', icon: Users, section: 'people' },
  { href: '/admin/trainers', parent: '/admin/users', labelKey: 'trainers', icon: UserCog, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'people' },
  { href: '/admin/access-grants', parent: '/admin/users', labelKey: 'accessGrants', icon: KeyRound, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'people' },
  { href: '/admin/nfc-cards', parent: '/admin/users', labelKey: 'nfcCards', icon: Nfc, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'people' },
  { href: '/admin/team', parent: '/admin/users', labelKey: 'team', icon: Lock, tiers: ['SUPER_ADMIN'], section: 'people' },
  { href: '/admin/i18n', labelKey: 'i18n', icon: Languages, tiers: ['SUPER_ADMIN'], section: 'people' },

  // Finance (money pages are SUPER_ADMIN only)
  { href: '/admin/finance', labelKey: 'finance', icon: CreditCard, tiers: ['SUPER_ADMIN'], section: 'commerce' },
  { href: '/admin/financials', parent: '/admin/finance', labelKey: 'financials', icon: Wallet, tiers: ['SUPER_ADMIN'], section: 'commerce' },
  { href: '/admin/finance/payouts', parent: '/admin/finance', labelKey: 'payouts', icon: Landmark, tiers: ['SUPER_ADMIN'], section: 'commerce' },
  { href: '/admin/disputes', parent: '/admin/finance', labelKey: 'disputes', icon: Scale, tiers: ['SUPER_ADMIN'], section: 'commerce' },
  { href: '/admin/commissions', parent: '/admin/finance', labelKey: 'commissions', icon: Percent, tiers: ['SUPER_ADMIN'], section: 'commerce' },
  { href: '/admin/promos', labelKey: 'promos', icon: Tag, tiers: ['SUPER_ADMIN'], section: 'commerce' },
  { href: '/admin/gift-cards', parent: '/admin/promos', labelKey: 'giftCards', icon: Gift, tiers: ['SUPER_ADMIN'], section: 'commerce' },

  // Jobs
  { href: '/admin/gigs', labelKey: 'gigs', icon: Briefcase, section: 'career' },
  { href: '/admin/opportunities', labelKey: 'opportunities', icon: Radar, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'career' },
  { href: '/admin/studio', labelKey: 'studio', icon: ClipboardList, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'career', badgeKey: 'studioInquiries' },

  // Forum & communication
  { href: '/admin/forum', labelKey: 'forum', icon: MessageSquare, section: 'moderation', badgeKey: 'reportedForumPosts', badgeColor: 'yellow' },
  { href: '/admin/chat-moderation', parent: '/admin/forum', labelKey: 'chatModeration', icon: ShieldBan, tiers: ['SUPER_ADMIN', 'MANAGER', 'MODERATOR'], section: 'moderation', badgeKey: 'highSeverityChatFlags' },
  { href: '/admin/messages', parent: '/admin/forum', labelKey: 'messages', icon: ShieldAlert, section: 'moderation' },
  { href: '/admin/notifications', labelKey: 'notifications', icon: Bell, section: 'moderation' },
  { href: '/admin/update-emails', parent: '/admin/notifications', labelKey: 'updateEmails', icon: Mail, tiers: ['SUPER_ADMIN', 'MANAGER'], section: 'moderation' },
];

export const SECTION_ORDER: (keyof typeof adminDict.en.navSections)[] = [
  'overview',
  'aia',
  'learning',
  'aiTools',
  'content',
  'people',
  'commerce',
  'career',
  'moderation',
];

// The nav entry for the current page: exact match, otherwise the longest
// entry whose href is a path prefix (so /admin/live-trainings/[id]/leads
// highlights "Live Trainings", while /admin/finance/payouts keeps its own).
export function activeHref(pathname: string): string | undefined {
  let best: string | undefined;
  for (const item of NAV_ITEMS) {
    const h = item.href;
    if (pathname === h || (h !== '/admin' && pathname.startsWith(`${h}/`))) {
      if (!best || h.length > best.length) best = h;
    }
  }
  return best;
}

