// Reads the source of the course mentor: a new AI call must say whether it may leave Azure, otherwise a company's text (companyCourse.ts)
// could reach the Gemini fallback without anyone noticing. Behaviour is tested in companyIsolation.test.ts; this only stops omissions.
// callJson and the file / link / OCR readers need no check here: their azureOnly is a required argument, so the compiler asks for it.
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..');

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : files(path.join(dir, entry.name));
    return entry.name.endsWith('.ts') ? [path.join(dir, entry.name)] : [];
  });
}
const sources = files(root).map((file) => ({ name: path.relative(root, file).replace(/\\/g, '/'), code: fs.readFileSync(file, 'utf8') }));

/** The argument text of every `name(...)` or `name<T>(...)` call, matched to its own closing bracket. */
function callsOf(name: string, code: string): string[] {
  const calls: string[] = [];
  for (const match of code.matchAll(new RegExp(`\\b${name}(?:<[^()]*>)?\\(`, 'g'))) {
    const start = match.index + match[0].length - 1;
    let depth = 0;
    let end = start;
    do {
      if (code[end] === '(') depth++;
      if (code[end] === ')') depth--;
      end++;
    } while (depth > 0 && end < code.length);
    calls.push(code.slice(start, end));
  }
  return calls;
}
const offenders = (name: string, ok: (args: string) => boolean) =>
  sources.flatMap(({ name: file, code }) => callsOf(name, code).filter((args) => !ok(args)).map(() => file));

it('finds the calls it checks (the guard cannot pass on an empty list)', () => {
  const count = (name: string) => sources.reduce((n, { code }) => n + callsOf(name, code).length, 0);
  expect(count('callTextModel')).toBeGreaterThanOrEqual(4);
  expect(count('jsonWithModel')).toBeGreaterThanOrEqual(8);
});

it('every direct callTextModel call passes azureOnly, and none of them a fixed false', () => {
  expect(offenders('callTextModel', (args) => /\bazureOnly\b/.test(args) && !/azureOnly: false/.test(args))).toEqual([]);
});

it('every jsonWithModel call passes a meter, and every meter names its course', () => {
  // The meter is the last argument: a variable called meter, or an object that names the course.
  expect(offenders('jsonWithModel', (args) => /,\s*meter\??(?:: MentorMeter)?,?\s*\)$|\bkind:[^{}]*\bcourseId\b[^{}]*\},?\s*\)$/.test(args))).toEqual([]);
  const meters = sources.flatMap(({ name, code }) => (code.match(/\{[^{}]*\buserId\b[^{}]*\bkind:[^{}]*\}/g) ?? []).map((literal) => ({ name, literal })));
  expect(meters.length).toBeGreaterThanOrEqual(8);
  expect(meters.filter(({ literal }) => !/\bcourseId\b/.test(literal)).map(({ name }) => name)).toEqual([]);
});

it('nothing in the engine reaches Gemini directly', () => {
  expect(sources.filter(({ code }) => /@google\/generative-ai|callTextModelPlain/.test(code)).map(({ name }) => name)).toEqual([]);
});
