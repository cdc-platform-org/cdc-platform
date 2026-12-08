/**
 * Ready-made course agent - which platform workspaces (design studio, code studio, audio studio...) a lesson links to.
 * Exports: StudioTool, matchStudioLinks.
 *
 * Pure and deterministic, no AI: a tool from Aia's knowledge hub (knowledgeBase/hubEntries.ts, category "tools") fits a
 * lesson when one of its "fits courses and topics" phrases occurs in the lesson's title, topics or objectives. Only
 * site paths ("/...") are linked, so a lesson never points students to an outside address.
 * Callers: build.ts, update.ts.
 */

export interface StudioTool {
  title: string;
  url: string;
  topics: string;
  enabled: boolean;
}

const MAX_LINKS = 2;
const SITE_PATH = /^\/(?![/\\])[^\s\\]*$/;

function phrases(topics: string): string[] {
  return topics
    .split(/[,;\n]/)
    .map((p) => p.normalize('NFKC').trim().toLowerCase())
    .filter((p) => p.length >= 3);
}

export function matchStudioLinks(lessonText: string, tools: readonly StudioTool[]): { title: string; url: string }[] {
  const text = lessonText.normalize('NFKC').toLowerCase();
  const out: { title: string; url: string }[] = [];
  for (const tool of tools) {
    // "/\host" is read by browsers as "//host" (off-site): a path starts with ONE "/" and holds no backslash.
    if (!tool.enabled || !SITE_PATH.test(tool.url)) continue;
    if (phrases(tool.topics).some((p) => text.includes(p))) out.push({ title: tool.title, url: tool.url });
    if (out.length >= MAX_LINKS) break;
  }
  return out;
}
