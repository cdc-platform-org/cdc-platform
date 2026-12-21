// Run: node --test src/components/videoTutorials/__tests__/tutorialLanguage.test.ts (Node >= 22.18 strips TS types).
// Rules of the tutorial video language switch: where the new video continues and which language is remembered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { betterLanguage, readPreferredLanguage, resumeSeconds, savePreferredLanguage } from '../tutorialLanguage.ts';

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
};

test('another language continues at the same second, clamped to a shorter video', () => {
  assert.equal(resumeSeconds({ seconds: 30, share: null }, 90), 30);
  assert.equal(resumeSeconds({ seconds: 80, share: null }, 60), 59.5);
  assert.equal(resumeSeconds({ seconds: 0, share: null }, 60), 0);
});

test('another voice of the same video continues at the same share of it', () => {
  assert.equal(resumeSeconds({ seconds: 30, share: 0.5 }, 66), 33);
  assert.equal(resumeSeconds({ seconds: 60, share: 1 }, 66), 65.5);
});

test('an unknown or tiny length never gives a negative or NaN second', () => {
  for (const duration of [NaN, Infinity, 0]) assert.equal(resumeSeconds({ seconds: 30, share: null }, duration), 0);
  assert.equal(resumeSeconds({ seconds: 30, share: null }, 0.2), 0);
});

test('the choice is remembered only under the site language it was made in', () => {
  const store = memory();
  assert.equal(readPreferredLanguage('ka', () => store), null);
  savePreferredLanguage('en', 'ka', () => store);
  assert.equal(readPreferredLanguage('ka', () => store), 'en');
  assert.equal(readPreferredLanguage('tr', () => store), null);
});

test('blocked storage and damaged values mean "nothing remembered"', () => {
  const blocked = () => { throw new Error('SecurityError'); };
  assert.doesNotThrow(() => savePreferredLanguage('en', 'ka', blocked));
  assert.equal(readPreferredLanguage('ka', blocked), null);
  for (const raw of ['{', '"en"', '{"lang":5,"site":"ka"}', '{"lang":"../x","site":"ka"}']) {
    assert.equal(readPreferredLanguage('ka', () => ({ getItem: () => raw, setItem: () => undefined })), null);
  }
});

test('a video without the remembered language falls back to the site language, not to English', () => {
  assert.equal(betterLanguage({ language: 'en', availableLanguages: ['ka', 'en'] }, 'tr', 'ka'), 'ka');
  assert.equal(betterLanguage({ language: 'en', availableLanguages: ['en'] }, 'tr', 'ka'), null);
  assert.equal(betterLanguage({ language: 'tr', availableLanguages: ['ka', 'tr'] }, 'tr', 'ka'), null);
});
