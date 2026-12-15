// The Full-Stack Web Development seed: every document is well-formed, covers the stack the owner named, points at an official
// allow-listed source, carries no price or web address in its text, and the ingestion plan never touches an existing document.
import { MAX_EDITABLE_CHARS } from '../documents';
import { FULL_STACK_DOCUMENTS, FULL_STACK_FOLDER, planFullStackSeed } from '../fullStackWebSeed';
import { isOfficialUrl } from '../../knowledgeCurator/sourceRegistry';
import { domainOf } from '../../knowledgeCurator/urlGuard';

describe('FULL_STACK_DOCUMENTS', () => {
  it('has unique file names in the fullstack-- family and a title, source and text for each', () => {
    const names = FULL_STACK_DOCUMENTS.map((doc) => doc.sourceFilename);
    expect(new Set(names).size).toBe(names.length);
    for (const doc of FULL_STACK_DOCUMENTS) {
      expect(doc.sourceFilename).toMatch(/^fullstack--\d{2}-[a-z-]+\.md$/);
      expect(doc.title.length).toBeGreaterThan(5);
      expect(doc.content.startsWith('# ')).toBe(true);
    }
  });

  it('every text fits one editable chunk and is not a stub', () => {
    for (const doc of FULL_STACK_DOCUMENTS) {
      expect(doc.content.length).toBeLessThanOrEqual(MAX_EDITABLE_CHARS);
      expect(doc.content.length).toBeGreaterThan(900);
    }
  });

  it('every source is an https page on an allow-listed official host and sourceDomain matches it', () => {
    for (const doc of FULL_STACK_DOCUMENTS) {
      expect([doc.sourceUrl, isOfficialUrl(doc.sourceUrl)]).toEqual([doc.sourceUrl, true]);
      expect(doc.sourceDomain).toBe(domainOf(doc.sourceUrl));
    }
  });

  it('covers the whole stack: HTML/CSS, ES2025/TypeScript, React, Next.js, Node.js, PostgreSQL/Prisma, security and the studio method', () => {
    const all = FULL_STACK_DOCUMENTS.map((doc) => doc.content).join('\n');
    for (const word of ['HTML', 'CSS', 'ES2025', 'TypeScript', 'React', 'Next.js', 'Node.js', 'PostgreSQL', 'Prisma', 'XSS', 'SQL injection', 'CSRF']) expect(all).toContain(word);
    expect(FULL_STACK_DOCUMENTS.length).toBeGreaterThanOrEqual(9);
  });

  it('the method document states the order: a practical task and code first, review and explanation after', () => {
    const method = FULL_STACK_DOCUMENTS.find((doc) => doc.sourceFilename === 'fullstack--08-studio-teaching-method.md')!;
    const order = ['1. პატარა რეალური ამოცანა', '2. მოსწავლე თავად წერს კოდს', '4. კოდ-რევიუ', '5. ახსნა'].map((phrase) => method.content.indexOf(phrase));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('writes no web address, price or discount into the text (links live in sourceUrl, money in code)', () => {
    for (const doc of FULL_STACK_DOCUMENTS) {
      expect(doc.content).not.toMatch(/https?:\/\/|www\./i);
      expect(doc.content).not.toMatch(/₾|\bGEL\b|\$\d|€\d|ფასდაკლებ/);
    }
  });
});

describe('planFullStackSeed', () => {
  it('creates everything on an empty library', () => {
    const plan = planFullStackSeed(new Set());
    expect(plan.create).toHaveLength(FULL_STACK_DOCUMENTS.length);
    expect(plan.skip).toEqual([]);
  });

  it('never rewrites a document that already exists (admin-edited or trashed too)', () => {
    const plan = planFullStackSeed(new Set(['fullstack--03-react.md']));
    expect(plan.create.map((d) => d.sourceFilename)).not.toContain('fullstack--03-react.md');
    expect(plan.skip).toEqual(['fullstack--03-react.md']);
  });

  it('files the documents under a folder below programming-web', () => {
    expect(FULL_STACK_FOLDER.parentSlug).toBe('programming-web');
    expect(FULL_STACK_FOLDER.slug).toBe('fullstack-web');
  });
});
