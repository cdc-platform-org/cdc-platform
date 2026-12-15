import { assertOutputLanguage, LanguageGuardError, runQa, scriptShare } from '../linguisticQa';
import { EN_PARAS, KA_PARAS } from '../../__tests__/fixtures';

describe('linguistic QA (deterministic)', () => {
  test('clean EN and KA text passes', () => {
    expect(runQa('EN', EN_PARAS).ok).toBe(true);
    const ka = runQa('KA', KA_PARAS);
    expect(ka.issues.filter((i) => i.severity === 'ERROR')).toEqual([]);
    expect(ka.metrics.mkhedruliShare).toBeGreaterThan(0.95);
  });

  test('EN cliches over the threshold fail and are located by paragraph', () => {
    const paras = [...EN_PARAS, "In today's fast-paced world we must delve into the tapestry of habits. It is important to note that this is a game-changer."];
    const r = runQa('EN', paras);
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.code)).toContain('CLICHE_DENSITY');
    expect(r.hits.every((h) => h.paragraph === 5)).toBe(true);
    expect(r.hits.length).toBeGreaterThanOrEqual(4);
  });

  test('uniform rhythm and repeated openers are flagged', () => {
    const uniform = Array.from({ length: 12 }, () => 'The plan works well for you.').join(' ');
    const r = runQa('EN', [uniform]);
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['UNIFORM_RHYTHM', 'REPEATED_OPENERS']));
  });

  test('banned phrases from the style bible are errors', () => {
    expect(runQa('EN', [...EN_PARAS, 'This is a secret sauce.'], { bannedPhrases: ['secret sauce'] }).issues.map((i) => i.code)).toContain('BANNED_PHRASE');
  });

  test('KA: Georgian calques are located; leakage, Cyrillic, quotes, dashes, spacing, NFC are caught', () => {
    const calque = runQa('KA', [...KA_PARAS, 'ეს პროცესი ხორციელდება ყოველდღე და აქვს ადგილი ხშირად. ხორციელდება კვლავ, აქვს ადგილი ისევ.']);
    expect(calque.issues.map((i) => i.code)).toContain('CALQUE_DENSITY');
    expect(calque.hits.some((h) => h.phrase === 'ხორციელდება')).toBe(true);

    const messy = runQa('KA', ['This paragraph is written entirely in English so it leaks the language badly.', 'ტექსტი რუსულად: привет мир, как дела сегодня', 'ის თქვა: "კარგი"  და - წავიდა']);
    const codes = messy.issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['LANGUAGE_LEAKAGE', 'CYRILLIC_RUN', 'QUOTE_STYLE', 'DASH_STYLE', 'DOUBLE_SPACE']));
    expect(messy.ok).toBe(false);
  });

  test('KA: Latin names from the registry are allowed, others are errors', () => {
    const withName = ['ჩვენ ვმუშაობთ Notion-ში ყოველ დილით და ვწერთ ახალ ამოცანებს ერთ გრძელ სიაში.'];
    expect(runQa('KA', withName, { allowedLatin: ['Notion'] }).issues.find((i) => i.code === 'LATIN_RUN')).toBeUndefined();
    const w = runQa('KA', withName).issues.find((i) => i.code === 'LATIN_RUN');
    expect(w?.severity).toBe('ERROR'); // plan §9A.4: unexpected Latin runs are errors
  });

  test('unexpected historic/Mtavruli letters and non-NFC text are reported', () => {
    expect(runQa('KA', ['ტექსტი ᲐᲑ ასოებით და ჩვეულებრივი სიტყვებით დაწერილი'] ).issues.map((i) => i.code)).toContain('UNEXPECTED_LETTER_FORM');
    // Georgian letters have no composed forms, so the decomposed sequence is built from Latin e + U+0301 (é) inside a KA paragraph.
    const decomposed = `ტექსტი ჩვეულებრივი ქართული სიტყვებით დაწერილი წინადადება caf${String.fromCharCode(0x65, 0x301)}`;
    expect(runQa('KA', [decomposed]).issues.map((i) => i.code)).toContain('NOT_NFC');
  });

  test('language guard: a KA book cannot accept English output, and vice versa', () => {
    expect(scriptShare('გამარჯობა')).toBe(1);
    expect(() => assertOutputLanguage('KA', EN_PARAS.join(' '))).toThrow(LanguageGuardError);
    expect(() => assertOutputLanguage('KA', KA_PARAS.join(' '))).not.toThrow();
    expect(() => assertOutputLanguage('EN', KA_PARAS.join(' '))).toThrow(LanguageGuardError);
    expect(() => assertOutputLanguage('KA', `${KA_PARAS.join(' ')} Notion`, ['Notion'])).not.toThrow();
  });

  test('too-short and empty chapters fail; empty text cannot pass the language guard', () => {
    expect(runQa('EN', ['Short text here.'], { targetWords: 1500 }).issues.map((i) => i.code)).toContain('TOO_SHORT');
    expect(runQa('EN', EN_PARAS, { targetWords: 200 }).issues.map((i) => i.code)).not.toContain('TOO_SHORT');
    expect(runQa('EN', [], { targetWords: 100 }).issues.map((i) => i.code)).toEqual(expect.arrayContaining(['EMPTY', 'TOO_SHORT']));
    expect(() => assertOutputLanguage('KA', '')).toThrow(LanguageGuardError);
    expect(() => assertOutputLanguage('KA', '\n\n ')).toThrow(LanguageGuardError);
  });
});
