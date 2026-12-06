/**
 * Allow-list sanitizer for the HTML of a showcase project's write-up (Project.fullContent) — security audit F6.
 * Exports: sanitizeProjectHtml.
 *
 * The text starts as AI output from untrusted photos/notes and is edited by an admin; the public page renders it as
 * HTML, so a stray <script>, an onerror= handler or a javascript: link would run in every visitor's session. This
 * parses with a real HTML parser (cheerio/parse5, never regexes) and rebuilds the fragment from an allow-list:
 *  - elements outside the list are removed; script/style/iframe/object/embed/svg/math/form/template/noscript go with
 *    their contents, any other unknown element is unwrapped (its text stays);
 *  - attributes outside the list are dropped, so no on* handler or style survives;
 *  - href accepts only http(s)/mailto/tel/relative, src only http(s)/relative; target="_blank" gets rel=noopener.
 * It runs when a project is saved and again when it is served (covers rows stored before this existed); the browser
 * additionally passes it through DOMPurify (Frontend/pages/projects.tsx), so each layer is only a backstop.
 */
import * as cheerio from 'cheerio';
// domhandler is only a transitive dependency of cheerio: with pnpm's strict node_modules (the Docker build) it cannot be
// imported directly, so the node types are derived from cheerio's own API instead.
type Doc = ReturnType<cheerio.CheerioAPI['root']>[number];
type AnyNode = Doc | Doc['children'][number];
type Element = Extract<AnyNode, { attribs: unknown }>;

const ALLOWED_TAGS = new Set(['p', 'br', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'a', 'h2', 'h3', 'h4', 'blockquote', 'img']);
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'template', 'noscript', 'link', 'meta', 'base', 'title', 'textarea', 'select', 'button']);
const ALLOWED_ATTRS: Record<string, string[]> = { a: ['href', 'target', 'rel'], img: ['src', 'alt'] };

function safeUrl(value: string, protocols: string[]): boolean {
  // Browsers ignore tabs/newlines/control characters inside a scheme ("java\tscript:"), so strip them before judging.
  const cleaned = value.replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(cleaned)?.[1]?.toLowerCase();
  return scheme === undefined || protocols.includes(scheme);
}

export function sanitizeProjectHtml(html: string): string {
  const $ = cheerio.load(html, null, false);

  const clean = (node: AnyNode): void => {
    if (node.type === 'comment' || node.type === 'directive' || node.type === 'cdata') {
      $(node).remove();
      return;
    }
    // The parser types <script> and <style> as their own node kinds (not 'tag'): drop them with their contents.
    if (node.type === 'script' || node.type === 'style') {
      $(node).remove();
      return;
    }
    if (node.type !== 'tag') return; // plain text stays (cheerio re-escapes it on output)
    const el = node as Element;
    const name = el.name.toLowerCase();
    if (DROP_WITH_CONTENT.has(name)) {
      $(el).remove();
      return;
    }
    [...el.children].forEach(clean);
    if (!ALLOWED_TAGS.has(name)) {
      $(el).replaceWith($(el).contents());
      return;
    }
    const keep = ALLOWED_ATTRS[name] ?? [];
    for (const attr of Object.keys(el.attribs)) {
      if (!keep.includes(attr.toLowerCase())) delete el.attribs[attr];
    }
    if (name === 'a') {
      if (el.attribs.href !== undefined && !safeUrl(el.attribs.href, ['http', 'https', 'mailto', 'tel'])) delete el.attribs.href;
      if (el.attribs.target) {
        el.attribs.target = '_blank';
        el.attribs.rel = 'noopener noreferrer';
      }
    }
    if (name === 'img') {
      if (el.attribs.src === undefined || !safeUrl(el.attribs.src, ['http', 'https'])) {
        $(el).remove();
      }
    }
  };

  [...$.root().contents().toArray()].forEach(clean);
  return $.root().html() ?? '';
}
