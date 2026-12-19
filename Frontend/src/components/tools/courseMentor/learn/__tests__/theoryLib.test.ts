// Run: node --test src/components/tools/courseMentor/learn/__tests__/theoryLib.test.ts (Node >= 22.18 strips TS types).
// Lesson theory page: repairing stored Markdown that rendered as raw "##" text, the slide outline, practice-editor samples.
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { firstPracticeSample, inlineMentorText, normalizeMentorText, normalizeTheory, plainInline, practiceCodeOf, theoryOutline } from '../theoryLib.ts';

// The shape the Backend prompt asks for (courseMentorAgent/prompts/tutorPrompts.ts buildTheoryPrompt), on an HTML lesson.
const PAGE = [
  '## რატომ არის ეს მნიშვნელოვანი',
  'ყველა ვებგვერდი იწყება HTML-ით.',
  '',
  '---',
  '',
  '## ძირითადი იდეები',
  '### HTML **ელემენტი**',
  'ელემენტი იწყება `<p>` ტეგით.',
  '### ატრიბუტები:',
  'მაგალითად `href`.',
  '',
  '## ნამუშევარი მაგალითები',
  '### მაგალითი 1',
  '```html',
  '<h1>გამარჯობა</h1>',
  '## not a heading inside code',
  '```',
  '',
  '```css',
  'h1 { color: red; }',
  '```',
  '',
  '## გავრცელებული შეცდომები',
  '- დახურვის ტეგის დავიწყება',
  '',
  '## შეჯამება',
  '- HTML აღწერს **სტრუქტურას**',
  '- ტეგები `<` და `>` ნიშნებშია',
  '1. ატრიბუტი ტეგს ამატებს [ინფორმაციას](https://example.com)',
  '    - nested bullets are not takeaways',
].join('\n');

test('a well-formed page is left as it is', () => {
  assert.equal(normalizeTheory(PAGE), PAGE);
  assert.equal(normalizeTheory(PAGE.replace(/\n/g, '\r\n')), PAGE);
});

test('literal "\\n" escapes instead of line breaks are turned back into lines (the raw "##" bug)', () => {
  const escaped = PAGE.split('\n').join('\\n');
  assert.equal(escaped.includes('\n'), false);
  assert.equal(normalizeTheory(escaped), PAGE);
  assert.equal(normalizeTheory('## A\\n\\nsay \\"hi\\"\\n\\n## B'), '## A\n\nsay "hi"\n\n## B');
});

test('a JSON-escaped page round-trips exactly, including an escaped backslash inside a code sample', () => {
  const page = '## Strings\n\nSay "hi".\n\n```js\nconsole.log("a\\nb");\n\tindent();\n```\n\n## Summary\n- done';
  const stored = JSON.stringify(page).slice(1, -1); // what a JSON-escaped string stored as is looks like
  assert.equal(stored.includes('\n'), false);
  assert.equal(normalizeTheory(stored), page.replace('\t', '  '));
});

test('a page with real line breaks keeps a "\\n" written inside a code sample', () => {
  const page = '## Strings\n\n```js\nconsole.log("a\\nb");\n```\n\nText.';
  assert.equal(normalizeTheory(page), page);
});

test('a page wrapped in one ```markdown fence is unwrapped; an inner ```html block survives', () => {
  assert.equal(normalizeTheory('```markdown\n' + PAGE + '\n```'), PAGE);
  assert.equal(normalizeTheory('```\n' + PAGE + '\n```\n'), PAGE);
  const onlyCode = '```html\n<p>x</p>\n```';
  assert.equal(normalizeTheory(onlyCode), onlyCode);
});

test('a page that only starts with a sample block and ends with another is not "unwrapped" (prose would become code)', () => {
  for (const page of [
    '```md\n## Title\n```\n\nText.\n\n```html\n<p>x</p>\n```',
    '```md\n## Title\n```\n\nText.\n\n```\n<p>x</p>\n```',
    '```\n# comment\n```\n\nText.\n\n```js\nrun();\n```',
  ]) assert.equal(normalizeTheory(page), page, page);
});

test('a page indented by 4+ spaces (an indented code block to CommonMark) is dedented, keeping relative indents', () => {
  const indented = PAGE.split('\n').map((l) => (l ? `    ${l}` : l)).join('\n');
  assert.equal(normalizeTheory(indented), PAGE);
});

test('outline: sections, the first "###" group as concepts, last-section bullets as takeaways, code blocks', () => {
  const o = theoryOutline(PAGE);
  assert.deepEqual(o.sections, ['რატომ არის ეს მნიშვნელოვანი', 'ძირითადი იდეები', 'ნამუშევარი მაგალითები', 'გავრცელებული შეცდომები', 'შეჯამება']);
  assert.deepEqual(o.concepts, ['HTML ელემენტი', 'ატრიბუტები']);
  assert.deepEqual(o.takeaways, ['HTML აღწერს სტრუქტურას', 'ტეგები < და > ნიშნებშია', 'ატრიბუტი ტეგს ამატებს ინფორმაციას']);
  assert.deepEqual(o.codeBlocks, [
    { lang: 'html', code: '<h1>გამარჯობა</h1>\n## not a heading inside code' },
    { lang: 'css', code: 'h1 { color: red; }' },
  ]);
});

test('a heading ending in "#" (C#, F#) keeps it; a closing "#" run after a space is dropped', () => {
  const o = theoryOutline('## Key ideas\n### What is C#\n### F#\n### Closed heading ##\n## Summary\n- x');
  assert.deepEqual(o.concepts, ['What is C#', 'F#', 'Closed heading']);
});

test('outline of plain text has nothing to show', () => {
  assert.deepEqual(theoryOutline('Just one paragraph.'), { sections: [], concepts: [], takeaways: [], codeBlocks: [] });
  // A single section has no separate summary: its bullets are content, not takeaways.
  assert.deepEqual(theoryOutline('## One\n- a\n- b').takeaways, []);
});

test('a hostile very long heading / bullet line is handled fast (no regex backtracking freeze)', () => {
  const started = Date.now();
  const page = `## Real\n# a${' '.repeat(5000)}x\n## Summary\n- ${'_a '.repeat(5000)}`;
  const o = theoryOutline(page);
  // Generous for slow CI: without the length guard this input takes ~20 s.
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
  assert.deepEqual(o.sections, ['Real', 'Summary']);
  assert.equal(o.takeaways[0].length <= 140, true);
});

test('plainInline strips marks but keeps identifiers and long text is cut', () => {
  assert.equal(plainInline('**Bold** and _italic_ and `code`:'), 'Bold and italic and code');
  assert.equal(plainInline('`__init__` მეთოდი'), '__init__ მეთოდი');
  assert.equal(plainInline('~~ძველი~~ ახალი წესი'), 'ძველი ახალი წესი'); // GFM strikethrough (remark-gfm)
  assert.equal(plainInline('`__name__ == "__main__"` და **მთავარი**'), '__name__ == "__main__" და მთავარი');
  assert.equal(plainInline('snake_case_name stays'), 'snake_case_name stays');
  assert.equal(plainInline('x'.repeat(300)).length, 140);
});

test('practice editor samples: HTML first, CSS wrapped in <style>, JS runs, others do not', () => {
  assert.deepEqual(practiceCodeOf({ lang: 'html', code: '<p>x</p>\n' }), { language: 'html', code: '<p>x</p>' });
  assert.deepEqual(practiceCodeOf({ lang: '', code: '<div></div>' }), { language: 'html', code: '<div></div>' });
  assert.equal(practiceCodeOf({ lang: 'css', code: 'p{}' })?.code.startsWith('<style>\np{}\n</style>'), true);
  assert.deepEqual(practiceCodeOf({ lang: 'JavaScript', code: 'console.log(1)' }), { language: 'javascript', code: 'console.log(1)' });
  assert.equal(practiceCodeOf({ lang: 'python', code: 'print(1)' }), null);
  assert.equal(practiceCodeOf({ lang: '', code: 'print(1)' }), null);

  const { codeBlocks } = theoryOutline(PAGE);
  assert.deepEqual(firstPracticeSample([...codeBlocks].reverse()), { language: 'html', code: '<h1>გამარჯობა</h1>\n## not a heading inside code' });
  assert.equal(firstPracticeSample([{ lang: 'css', code: 'p{}' }])?.language, 'html');
  assert.equal(firstPracticeSample([{ lang: 'python', code: 'x' }]), null);
  assert.equal(firstPracticeSample([]), null);
});

test('other mentor fields: a short JSON-escaped text gets its line breaks back, code keeps a literal "\\n"', () => {
  assert.equal(normalizeMentorText('**შეცდომა**\\n- პირველი\\n- მეორე'), '**შეცდომა**\n- პირველი\n- მეორე');
  assert.equal(normalizeMentorText('გამოიყენე `"a\\nb"` სტრიქონი'), 'გამოიყენე `"a\\nb"` სტრიქონი');
  assert.equal(normalizeMentorText('პირველი\r\nმეორე'), 'პირველი\nმეორე');
  assert.equal(normalizeMentorText('```markdown\n## სათაური\nტექსტი\n```'), '## სათაური\nტექსტი');
  assert.equal(normalizeMentorText('ჩვეულებრივი ტექსტი'), 'ჩვეულებრივი ტექსტი');
});

test('mentor fields: a single literal "\\n" in prose stays, a bare fenced "# comment" stays code', () => {
  assert.equal(normalizeMentorText('რას დაბეჭდავს print("a\\nb")?'), 'რას დაბეჭდავს print("a\\nb")?');
  assert.equal(normalizeMentorText('C:\\new\\file.txt'), 'C:\\new\\file.txt');
  assert.equal(normalizeMentorText('პასუხი:\\n- ერთი'), 'პასუხი:\n- ერთი');
  const fenced = '```\n# გამოასწორე ასე\nprint(x)\n```';
  assert.equal(normalizeMentorText(fenced), fenced);
  assert.equal(normalizeMentorText('```\n## სათაური\nტექსტი\n```'), '## სათაური\nტექსტი');
});

test('one-line fields: quiz operators stay as written, code marks render, stray "##" and line breaks go', () => {
  for (const option of ['>', '>=', '*', '-', '+', 'x*y*z', '__init__', '1.', '# comment']) {
    assert.deepEqual(inlineMentorText(option), { text: option, markdown: false });
  }
  assert.deepEqual(inlineMentorText('`HTML`-ის სტრუქტურა'), { text: '`HTML`-ის სტრუქტურა', markdown: true });
  assert.deepEqual(inlineMentorText('## **მთავარი** იდეა'), { text: '**მთავარი** იდეა', markdown: true });
  assert.deepEqual(inlineMentorText('> `a` b'), { text: '\\> `a` b', markdown: true });
  assert.deepEqual(inlineMentorText('1. `x` y'), { text: '1\\. `x` y', markdown: true });
  assert.deepEqual(inlineMentorText('პირველი\n\nმეორე'), { text: 'პირველი მეორე', markdown: false });
});
