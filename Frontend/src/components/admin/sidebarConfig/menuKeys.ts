/**
 * What can be removed from the admin menu and how a removal is named.
 * A key is a page path ("/admin/blog") or "section:<name>". The server enforces the same protected list
 * (Backend/src/services/cms/adminSidebarConfig.ts) — change both together.
 */
import { NAV_ITEMS, NavItem } from '../adminNav';

export type SectionName = NavItem['section'];

export const sectionKey = (section: SectionName) => `section:${section}`;

// Dashboard, team permissions and Aia settings: removing one could lock the owner out.
const PROTECTED_PAGES = new Set(['/admin', '/admin/team', '/admin/aia/settings']);

export const isProtectedPage = (href: string) => PROTECTED_PAGES.has(href);

// A section that holds a protected page cannot be removed as a whole.
export const isProtectedSection = (section: SectionName) =>
  NAV_ITEMS.some((item) => item.section === section && PROTECTED_PAGES.has(item.href));

export const isRemoved = (item: NavItem, removed: string[]) =>
  removed.includes(item.href) || removed.includes(sectionKey(item.section));

// Every key that has to go for this page to be visible again.
export const restoreKeys = (item: NavItem) => [item.href, sectionKey(item.section)];
