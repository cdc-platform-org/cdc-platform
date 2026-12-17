// Project write-ups are stored as HTML (the AI Project Builder writes <p> paragraphs; the public /projects modal renders it
// sanitized). The admin project editor (components/admin/projects/editor/ProjectContentField.tsx) lets an admin edit that as
// plain text when it is nothing but paragraphs: paragraphs are separated by an empty line, a single line break stays a <br>.
// Anything richer (lists, links, bold) is edited as HTML instead, so nothing is lost silently.

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

function decode(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+|#39);/gi, (whole, name: string) => {
    const lower = name.toLowerCase();
    if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith('#')) return String.fromCodePoint(Number(lower.slice(1)));
    return ENTITIES[lower] ?? whole;
  });
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The write-up as plain paragraphs, or null when it holds more than <p> and <br> (then it is edited as HTML). */
export function htmlToParagraphText(html: string): string | null {
  const trimmed = html.trim();
  if (!trimmed) return '';
  const paragraphs: string[] = [];
  const rest = trimmed.replace(/<p>((?:[^<]|<br\s*\/?>)*)<\/p>\s*/gi, (_m, inner: string) => {
    paragraphs.push(decode(inner.replace(/<br\s*\/?>/gi, '\n')).trim());
    return '';
  });
  return rest.trim() ? null : paragraphs.filter(Boolean).join('\n\n');
}

/** Plain paragraphs back to HTML: an empty line starts a new paragraph, a single line break becomes <br>. */
export function paragraphTextToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}
