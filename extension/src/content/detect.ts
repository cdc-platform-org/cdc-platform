/**
 * Which Office app is this frame, and does it host the editor UI (the ribbon)?
 * Excel/Word/PowerPoint for the web often run the editor inside an iframe on
 * *.officeapps.live.com while the top page is a shell; background/index.ts uses the
 * `appFrame` flag to send lessons to the frame that has the buttons.
 */
import type { OfficeApp } from '../lessons/types';

export function detectApp(url: string, title: string): Exclude<OfficeApp, 'start'> | 'other' {
  const u = url.toLowerCase();
  const tl = title.toLowerCase();
  if (/excel\.cloud\.microsoft|xlviewer|\/x\/_layouts|\.xlsx?(\b|$)|excel/.test(u) || /\bexcel\b/.test(tl)) return 'excel';
  if (/word\.cloud\.microsoft|wordeditorframe|\/w\/_layouts|\.docx?(\b|$)|word-edit|\bword\b/.test(u) || /\bword\b/.test(tl)) return 'word';
  if (/powerpoint\.cloud\.microsoft|powerpointframe|\/p\/_layouts|\.pptx?(\b|$)|powerpoint/.test(u) || /powerpoint/.test(tl)) return 'powerpoint';
  return 'other';
}

/** The editor ribbon: a tablist with a Home tab (en or ka UI). */
export function hasRibbon(root: ParentNode = document): boolean {
  const tabs = Array.from(root.querySelectorAll('[role="tab"]'));
  return tabs.some((t) => /^(home|საწყისი)$/i.test((t.textContent || t.getAttribute('aria-label') || '').trim()));
}

/** The top page embeds the editor in a child frame — then the child shows the tutor UI. */
export function embedsOfficeFrame(root: ParentNode = document): boolean {
  return !!root.querySelector('iframe[src*="officeapps.live.com"], iframe[name="WacFrame"], iframe#WacFrame_Excel_0, iframe[id^="WacFrame"]');
}
