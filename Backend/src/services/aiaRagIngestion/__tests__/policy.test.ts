// Aia RAG auto-ingestion - the pure rules: the fingerprint that deduplicates, what is removed before anything is stored,
// which subject folder a material is routed to, the course folder slug and the row cutting. No database.
import { CHUNK_MAX_CHARS } from '../../knowledgeBase/chunking';
import {
  autoSourceFilename,
  classifySubject,
  contentHash,
  isAutoSourceFilename,
  packRows,
  prepareText,
  ROW_CHARS,
  sourceFolderSlug,
} from '../policy';

describe('contentHash (deduplication fingerprint)', () => {
  const text = 'Photoshop-ის ფენები.\n\nფენა არის გამჭვირვალე ფურცელი.';

  it('is a sha256 hex digest and names the document aia-auto/<hash>', () => {
    const hash = contentHash(text);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(autoSourceFilename(hash)).toBe(`aia-auto/${hash}`);
    expect(isAutoSourceFilename(autoSourceFilename(hash))).toBe(true);
    expect(isAutoSourceFilename('trainer-share/abc')).toBe(false);
  });

  it('treats a re-export of the same material as the same material (line endings, spaces, NBSP, Unicode form)', () => {
    const variants = [text.replace(/\n/g, '\r\n'), `  ${text}  `, text.replace(/ /g, '\u00a0'), text.replace(/ /g, '   '), text.normalize('NFD')];
    for (const variant of variants) expect(contentHash(variant)).toBe(contentHash(text));
  });

  it('tells different materials apart', () => {
    expect(contentHash(`${text} დამატებითი წინადადება.`)).not.toBe(contentHash(text));
    expect(contentHash('Layer basics')).not.toBe(contentHash('layer basics')); // case is content
  });
});

describe('prepareText (nothing personal or secret is stored)', () => {
  it('removes e-mail addresses, phone numbers and Georgian personal numbers', () => {
    const out = prepareText('მასწავლებელი: nino.b@example.ge, ტელ: +995 599 12 34 56, მობ. 599123456, პ/ნ 01024012345.');
    expect(out).not.toMatch(/example\.ge|599|01024012345/);
    expect(out).toContain('[…]');
  });

  it('keeps teaching numbers: years, ranges, prices, formulas, decimals', () => {
    const lesson = 'რენესანსი 1400-1600 წლებში. ფასი 1500 ლარი. x = 12345 * 2. 2026-12-18. π ≈ 3.14159265358, e = 2,71828182845.';
    expect(prepareText(lesson)).toBe(lesson);
  });

  it('removes credentials pasted into a tutorial', () => {
    const out = prepareText('const key = "sk-proj-abcdefghijklmnop1234";\nAPI_KEY=supersecretvalue123\nნაბიჯი 2: გაუშვი სკრიპტი.');
    expect(out).not.toMatch(/sk-proj-abcdefghijklmnop1234|supersecretvalue123/);
    expect(out).toContain('ნაბიჯი 2: გაუშვი სკრიპტი.');
  });

  it('keeps paragraphs (the chunker cuts on them) and collapses blank-line runs', () => {
    expect(prepareText('პირველი აბზაცი.\r\n\r\n\r\n\r\nმეორე აბზაცი.   \nგაგრძელება.')).toBe('პირველი აბზაცი.\n\nმეორე აბზაცი.\nგაგრძელება.');
  });
});

describe('classifySubject (folder routing)', () => {
  it('routes a Georgian design material to design-graphics', () => {
    expect(classifySubject({ courseTitle: 'გრაფიკული დიზაინი', materialTitle: 'ლოგოს შექმნა', text: 'Photoshop-ში და Illustrator-ში ლოგოს დიზაინი, ტიპოგრაფია და ბრენდინგი.' })).toBe('design-graphics');
  });

  it('routes a web course to programming-web and an AI course to ai-tools', () => {
    expect(classifySubject({ courseTitle: 'Web Development', materialTitle: 'Lesson 1', text: 'HTML and CSS basics, then JavaScript functions and a small React app on GitHub.' })).toBe('programming-web');
    expect(classifySubject({ courseTitle: 'AI ასისტენტები', materialTitle: 'პრომპტინგი', text: 'ChatGPT, Gemini და Claude: როგორ დავწეროთ კარგი პრომპტი.' })).toBe('ai-tools');
  });

  it('routes business and video material', () => {
    expect(classifySubject({ courseTitle: 'Startup English', materialTitle: 'Investor pitch', text: 'Practise the pitch for an investor: sales, marketing and the budget.' })).toBe('business-office');
    expect(classifySubject({ courseTitle: 'ვიდეო მონტაჟი', materialTitle: 'DaVinci Resolve', text: 'ვიდეოს მონტაჟი, აუდიო და მუსიკა.' })).toBe('video-audio-3d');
  });

  it('weights the titles: the course title decides when the text is generic', () => {
    expect(classifySubject({ courseTitle: 'Python', materialTitle: 'Week 3', text: 'Read the chapter and answer the questions at the end.' })).toBe('programming-web');
  });

  it('sends unrelated material (a curriculum, a history lesson) to uncategorized, not to programming', () => {
    expect(classifySubject({ courseTitle: 'საქართველოს ისტორია', materialTitle: 'სასწავლო პროგრამა', text: 'სასწავლო პროგრამა: დავით აღმაშენებელი, დიდგორის ბრძოლა, 1121 წელი. პროგრამა მოიცავს ათ თემას.' })).toBe('uncategorized');
  });

  it('sends a tie between two subjects to uncategorized for the admin to sort', () => {
    expect(classifySubject({ courseTitle: '', materialTitle: '', text: 'figma figma figma python python python' })).toBe('uncategorized');
  });

  it('does not let one word repeated on every page outvote the rest', () => {
    const text = `${'video '.repeat(200)} HTML CSS JavaScript React`;
    expect(classifySubject({ courseTitle: 'Frontend', materialTitle: 'Notes', text })).toBe('programming-web');
  });
});

describe('sourceFolderSlug', () => {
  it('is stable per tool and course, and different across tools and courses', () => {
    const a = sourceFolderSlug('course-mentor', 'course-1');
    expect(a).toBe(sourceFolderSlug('course-mentor', 'course-1'));
    expect(a).toMatch(/^auto-course-mentor-[0-9a-f]{12}$/);
    expect(sourceFolderSlug('teacher-toolkit', 'course-1')).not.toBe(a);
    expect(sourceFolderSlug('course-mentor', 'course-2')).not.toBe(a);
  });
});

describe('packRows', () => {
  const paragraph = (n: number) => `აბზაცი ${n}: ${'სიტყვა '.repeat(60).trim()}.`;
  const text = Array.from({ length: 40 }, (_, i) => paragraph(i)).join('\n\n');

  it('cuts into rows no longer than ROW_CHARS and loses no word', () => {
    const rows = packRows(text);
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) expect(row.length).toBeLessThanOrEqual(ROW_CHARS);
    expect(rows.join(' ').split(/\s+/).filter(Boolean)).toEqual(text.split(/\s+/).filter(Boolean));
  });

  it('keeps a long paragraph without spaces within bounds too', () => {
    const rows = packRows('x'.repeat(10_000));
    for (const row of rows) expect(row.length).toBeLessThanOrEqual(Math.max(ROW_CHARS, CHUNK_MAX_CHARS));
    expect(rows.join('').replace(/\s/g, '')).toBe('x'.repeat(10_000)); // pieces of one unbreakable word are joined by a blank line
  });
});
