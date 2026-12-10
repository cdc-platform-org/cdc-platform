/**
 * Rules for the removed ("trashed") admin sidebar entries, stored as one SiteContent row.
 * The HTTP routes are in routes/admin/adminSidebarConfig.ts; the menu itself and its copy of the protected list are in
 * Frontend/src/components/admin/adminNav.ts and sidebarConfig/menuKeys.ts.
 */
import { z } from 'zod';

export const ADMIN_SIDEBAR_PAGE = 'admin-sidebar';

// Removing any of these could lock the owner out of the panel or of its permissions. A section holding one of them
// cannot be removed as a whole either.
const PROTECTED_KEYS = new Set([
  '/admin',
  '/admin/team',
  '/admin/aia/settings',
  'section:overview',
  'section:aia',
  'section:people',
]);

// A key is an admin page path or "section:<name>".
const KEY_PATTERN = /^(?:\/admin(?:\/[a-z0-9-]+)*|section:[a-zA-Z]+)$/;

const isRemovable = (key: unknown): key is string =>
  typeof key === 'string' && key.length <= 120 && KEY_PATTERN.test(key) && !PROTECTED_KEYS.has(key);

export const adminSidebarSchema = z.object({
  removed: z
    .array(z.string().refine(isRemovable, 'This menu entry cannot be removed.'))
    .max(200)
    .transform((keys) => [...new Set(keys)]),
});

// Reading is forgiving: a hand-edited or outdated row must never hide a protected entry or break the menu.
export function readRemovedKeys(content: unknown): string[] {
  const removed = (content as { removed?: unknown } | null)?.removed;
  return Array.isArray(removed) ? [...new Set(removed.filter(isRemovable))] : [];
}
