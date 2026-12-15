/**
 * The Audio & Karaoke Studio's translations (audioStudioPro.json, all 9 languages) without a browser: every language has every
 * string with the same {{placeholders}} and line breaks as English (a missing placeholder would show a sentence without its
 * number or file name), and nothing was left in English by mistake. Key parity of all namespaces is also checked by
 * scripts/check-locale-parity.js; this adds what that cannot see.
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const LOCALES = ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'] as const;
type Tree = { [key: string]: string | Tree };

function load(locale: string): Record<string, string> {
  const file = path.join(__dirname, '..', '..', 'public', 'locales', locale, 'audioStudioPro.json');
  const flat: Record<string, string> = {};
  const walk = (node: Tree, prefix: string) => {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string') flat[`${prefix}${key}`] = value;
      else walk(value, `${prefix}${key}.`);
    }
  };
  walk(JSON.parse(fs.readFileSync(file, 'utf8')) as Tree, '');
  return flat;
}

const placeholders = (text: string) => (text.match(/\{\{\s*\w+\s*\}\}/gu) ?? []).sort();

/** Words that are the same in other languages (units, borrowed names); everything else must have been translated. */
const SAME_AS_ENGLISH = new Set([
  'modes.edit', 'modes.karaoke', 'stems.names.bass', 'stems.solo', 'stems.volume', 'stems.pan', 'stems.panOf', 'stems.center',
  'stems.pause', 'stems.presets.acapella', 'booth.ms', 'booth.micTitle', 'booth.mic.device', 'booth.mic.unnamed', 'booth.fx.reverb',
  'karaoke.tapButton', 'karaoke.tapProgress', 'stems.errors.EXPORT',
]);

const english = load('en');

test.describe('audioStudioPro translations', () => {
  test('English is not empty', () => {
    expect(Object.keys(english).length).toBeGreaterThan(200);
  });

  for (const locale of LOCALES.filter((l) => l !== 'en')) {
    test(`${locale}: same strings, placeholders and line breaks as English`, () => {
      const strings = load(locale);
      expect(Object.keys(strings).sort()).toEqual(Object.keys(english).sort());
      for (const [key, text] of Object.entries(strings)) {
        expect(text.trim(), key).not.toBe('');
        expect(placeholders(text), key).toEqual(placeholders(english[key]));
        expect(text.split('\n').length, key).toBe(english[key].split('\n').length);
        expect(text, key).not.toContain(String.fromCharCode(0xfffd)); // the "replacement character" of a broken encoding
      }
    });

    test(`${locale}: translated, not left in English`, () => {
      const strings = load(locale);
      const left = Object.keys(strings).filter((key) => strings[key] === english[key] && !SAME_AS_ENGLISH.has(key));
      expect(left).toEqual([]);
    });
  }
});
