// Run: node --test src/components/auth/__tests__/inAppBrowserHintCopy.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { IN_APP_BROWSER_HINT_COPY, inAppBrowserHintCopy } from '../inAppBrowserHintCopy.ts';

const SITE_LOCALES = ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az']; // = next-i18next.config.js locales

test('every site locale has all four strings, non-empty', () => {
  assert.deepEqual(Object.keys(IN_APP_BROWSER_HINT_COPY).sort(), [...SITE_LOCALES].sort());
  for (const lang of SITE_LOCALES) {
    for (const key of ['hint', 'copyLink', 'linkCopied', 'copyManually'] as const) {
      assert.ok(IN_APP_BROWSER_HINT_COPY[lang][key].trim().length > 0, `${lang}.${key}`);
    }
  }
});

test('KA and EN carry the exact approved wording', () => {
  assert.equal(inAppBrowserHintCopy('ka').hint, 'თუ Google-ით შესვლისას პაროლს გთხოვთ, გახსენით გვერდი Chrome ან Safari ბრაუზერში.');
  assert.equal(inAppBrowserHintCopy('ka').copyLink, 'ბმულის კოპირება');
  assert.equal(inAppBrowserHintCopy('en').hint, 'If Google asks for your password here, open this page in Chrome or Safari.');
  assert.equal(inAppBrowserHintCopy('en').copyLink, 'Copy link');
});

test('unknown or missing locale falls back to English', () => {
  assert.equal(inAppBrowserHintCopy(undefined), IN_APP_BROWSER_HINT_COPY.en);
  assert.equal(inAppBrowserHintCopy('ru'), IN_APP_BROWSER_HINT_COPY.en);
});
