// Aia knowledge: the pure part of the coverage check - key words of a topic, word endings (Georgian case
// endings, English forms), how many of them a passage must contain, and when two goals are one subject.
// No database: findTopicCoverage is covered in routes/__tests__/aiaKnowledgeGap.test.ts.
import { MIN_PASSAGES, passageMatches, requiredTerms, sameTopic, scrubPersonalData, stemOf, topicKey, topicTerms } from '../topicSearch';

const stems = (...words: string[]) => new Set(words.map((w) => stemOf(w.toLowerCase())));

describe('stemOf', () => {
  it('strips a Georgian case ending and cuts to six letters; other scripts are only cut', () => {
    expect(stemOf('დიზაინი')).toBe('დიზაინ');
    expect(stemOf('დიზაინის')).toBe('დიზაინ');
    expect(stemOf('გრაფიკული')).toBe('გრაფიკ');
    expect(stemOf('designer')).toBe('design');
    expect(stemOf('photoshop')).toBe('photos');
  });

  it('lets short inflected Georgian words meet ("ენა" / "ენის"), and keeps at least two letters', () => {
    expect(stemOf('ენა')).toBe(stemOf('ენის'));
    expect(stemOf('ინგლისური')).toBe(stemOf('ინგლისურის'));
    expect(stemOf('ისი').length).toBeGreaterThanOrEqual(2);
    expect(stemOf('ვებ')).toBe('ვებ');
  });
});

describe('topicTerms', () => {
  it('cuts every word to its comparable form, so word endings meet (Georgian and English)', () => {
    expect(topicTerms('გრაფიკული დიზაინი')).toEqual(['გრაფიკ', 'დიზაინ']);
    expect(topicTerms('გრაფიკული დიზაინის')).toEqual(topicTerms('გრაფიკული დიზაინი'));
    expect(topicTerms('Graphic designer')).toEqual(topicTerms('graphic DESIGN'));
  });

  it('drops request words that name no subject, in several languages', () => {
    expect(topicTerms('მინდა ვისწავლო პითონი')).toEqual(['პითონ']);
    expect(topicTerms('I want to learn the basics of Python')).toEqual(['python']);
    expect(topicTerms('Kurs für Grundlagen Python lernen')).toEqual(['python']);
  });

  it('drops the Georgian endings that a hyphen leaves behind ("AI-ით", "Figma-ში")', () => {
    expect(topicTerms('გრაფიკული დიზაინი AI-ით')).toEqual(['გრაფიკ', 'დიზაინ', 'ai']);
    expect(topicTerms('Figma-ში UI დიზაინი')).toEqual(['figma', 'ui', 'დიზაინ']);
  });

  it('is empty for text with no usable words, and caps very long topics', () => {
    expect(topicTerms('')).toEqual([]);
    expect(topicTerms('a - 1 / ?')).toEqual([]);
    expect(topicTerms('ახალი კურსი')).toEqual([]);
    expect(topicTerms(Array.from({ length: 40 }, (_, i) => `word${String.fromCharCode(97 + (i % 26))}${i}x`).join(' ')).length).toBeLessThanOrEqual(12);
  });
});

describe('topicKey', () => {
  it('does not depend on word order or word endings, and is empty without key words', () => {
    expect(topicKey('გრაფიკული დიზაინი')).toBe(topicKey('დიზაინი გრაფიკული'));
    expect(topicKey('Graphic Design!')).toBe(topicKey('graphic designs'));
    expect(topicKey('მინდა ვისწავლო')).toBe('');
  });
});

describe('sameTopic', () => {
  it('treats a goal that adds or drops words as the same subject', () => {
    expect(sameTopic('გრაფიკული დიზაინი', 'გრაფიკული დიზაინი AI-ით')).toBe(true);
    expect(sameTopic('გრაფიკული დიზაინი AI-ით', 'დიზაინი')).toBe(true);
    expect(sameTopic('Graphic design', 'graphic designs')).toBe(true);
  });

  it('keeps different subjects apart, and never matches text without key words', () => {
    expect(sameTopic('გრაფიკული დიზაინი', 'პითონი')).toBe(false);
    expect(sameTopic('გრაფიკული დიზაინი', 'გრაფიკული ტაბლოები')).toBe(false);
    expect(sameTopic('', 'პითონი')).toBe(false);
    expect(sameTopic('ახალი კურსი', 'ახალი კურსი')).toBe(false);
  });
});

describe('requiredTerms', () => {
  it('asks for every word of a short topic and about 60% of a longer one', () => {
    expect([1, 2, 3, 4, 5, 6].map(requiredTerms)).toEqual([1, 2, 2, 3, 3, 4]);
  });
});

describe('passageMatches', () => {
  const terms = topicTerms('გრაფიკული დიზაინი');
  it('needs all words of a two-word topic', () => {
    expect(passageMatches(terms, stems('გრაფიკული', 'დიზაინის', 'საფუძვლები'))).toBe(true);
    expect(passageMatches(terms, stems('გრაფიკული', 'ფოტოგრაფია'))).toBe(false);
  });

  it('finds a short inflected topic: "ინგლისური ენა" in "ინგლისური ენის გრამატიკა"', () => {
    expect(passageMatches(topicTerms('ინგლისური ენა'), stems('ინგლისური', 'ენის', 'გრამატიკა'))).toBe(true);
  });

  it('matches English endings and never matches an empty topic', () => {
    expect(passageMatches(topicTerms('web design'), stems('Web', 'designer'))).toBe(true);
    // Only the first six letters are compared, nothing is guessed beyond that: "websit" is not "web".
    expect(passageMatches(topicTerms('web design'), stems('Designing', 'websites'))).toBe(false);
    expect(passageMatches([], stems('anything'))).toBe(false);
  });

  it('one passage is enough to count as covered (a short uploaded document is a single passage)', () => {
    expect(MIN_PASSAGES).toBe(1);
  });
});

describe('scrubPersonalData', () => {
  it('removes e-mail addresses and phone numbers a guest may have typed, keeps the topic', () => {
    expect(scrubPersonalData('გრაფიკული დიზაინი nino@example.ge +995 555 12 34 56', 160)).toBe('გრაფიკული დიზაინი');
    expect(scrubPersonalData('Web design, call 555-123-4567 or mail Jane.Doe+x@mail.example.com', 160)).toBe('Web design, call or mail');
    expect(scrubPersonalData('Python 3.12 და SQL', 160)).toBe('Python 3.12 და SQL'); // version numbers are not phone numbers
  });

  it('collapses whitespace and cuts to the length', () => {
    expect(scrubPersonalData('  a   b  ', 160)).toBe('a b');
    expect(scrubPersonalData('abcdef', 3)).toBe('abc');
  });
});
