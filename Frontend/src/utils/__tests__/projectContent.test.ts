// node --test src/utils/__tests__/projectContent.test.ts — the plain-text editing of a project write-up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';

type Resolve = (specifier: string, context: unknown) => unknown;
// registerHooks exists in Node >= 22.15; this repo's @types/node predates it, hence the narrow cast. Node strips the types but
// needs the `.ts` extension on a relative import.
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: unknown, next: Resolve) => unknown }) => void };
registerHooks({
  resolve: (specifier, context, next) => next(/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context),
});
// @ts-expect-error TS5097 — imported with its .ts extension for node's type stripping
const { htmlToParagraphText, paragraphTextToHtml } = (await import('../projectContent.ts')) as typeof import('../projectContent');

test('an AI write-up of paragraphs edits as plain text and saves back to the same HTML', () => {
  const html = '<p>Students built apps &amp; games.</p>\n<p>Line one<br>line two</p>';
  const text = htmlToParagraphText(html);
  assert.equal(text, 'Students built apps & games.\n\nLine one\nline two');
  assert.equal(paragraphTextToHtml(text!), '<p>Students built apps &amp; games.</p><p>Line one<br>line two</p>');
});

test('anything richer than paragraphs stays HTML', () => {
  assert.equal(htmlToParagraphText('<p>Hi <strong>all</strong></p>'), null);
  assert.equal(htmlToParagraphText('<ul><li>a</li></ul>'), null);
  assert.equal(htmlToParagraphText('loose text'), null);
  assert.equal(htmlToParagraphText('   '), '');
});

test('typed text is escaped, so it can never become markup', () => {
  assert.equal(paragraphTextToHtml('<script>x</script>\r\n\r\n  second  '), '<p>&lt;script&gt;x&lt;/script&gt;</p><p>second</p>');
  assert.equal(htmlToParagraphText('<p>&lt;b&gt; &#4304; &#x10D0;</p>'), '<b> ა ა');
  // Out of Unicode range: kept as written instead of crashing the editor.
  assert.equal(htmlToParagraphText('<p>&#x110000; &#99999999;</p>'), '&#x110000; &#99999999;');
});
