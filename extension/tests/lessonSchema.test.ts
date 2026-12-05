// Every bundled lesson passes both the runtime validator and the JSON Schema; the validator
// catches the mistakes authors make most.
import Ajv from 'ajv';
import schema from '../src/lessons/lesson.schema.json';
import { LESSONS } from '../src/lessons';
import { validateLesson } from '../src/lessons/validate';

const ajv = new Ajv({ allErrors: true, strict: false });
const validate = ajv.compile(schema);

describe('bundled lessons', () => {
  it.each(LESSONS.map((l) => [l.id, l]))('%s is valid', (_id, lesson) => {
    expect(validateLesson(lesson)).toEqual([]);
    expect(validate(lesson) ? [] : validate.errors).toEqual([]);
  });

  it('have unique ids and real practice regexes that accept their own answer', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
    for (const l of LESSONS) {
      const c = l.practice?.check;
      if (c?.type === 'cellFormula' && 'regex' in c.expected && l.practice?.answer) {
        expect(new RegExp(c.expected.regex).test(l.practice.answer.en)).toBe(true);
      }
    }
  });

  it('every Excel lesson has a practice with an automatic check', () => {
    for (const l of LESSONS.filter((x) => x.app === 'excel')) expect(l.practice?.check.type).not.toBe('manual');
  });
});

describe('validateLesson', () => {
  const base = () => JSON.parse(JSON.stringify(LESSONS[1]));
  it('rejects a missing translation', () => {
    const l = base();
    delete l.steps[0].text.ka;
    expect(validateLesson(l).join()).toMatch(/steps\[0\]\.text/);
  });
  it('rejects a click step without target and a bad regex', () => {
    const l = base();
    l.steps[0] = { text: { ka: 'a', en: 'a' }, advanceOn: { type: 'click' } };
    l.practice.commonMistakes[0].match = '(';
    const errs = validateLesson(l).join('\n');
    expect(errs).toMatch(/needs a target/);
    expect(errs).toMatch(/invalid regex/);
  });
  it('rejects a bad cell address and expected with both regex and value', () => {
    const l = base();
    l.practice.check = { type: 'cellFormula', cell: 'b4', expected: { regex: 'x', value: 'y' } };
    expect(validateLesson(l).join('\n')).toMatch(/cell: like A1[\s\S]*exactly one/);
  });
});
