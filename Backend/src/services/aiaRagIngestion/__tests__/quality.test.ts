// Aia RAG auto-ingestion - the usefulness filter: real lessons pass (Georgian and English, with a teacher's contact line or
// a table of contents), while grade sheets, class lists, contact lists, number tables, broken extractions, templates and
// stray lines are dropped before anything is stored. No database.
import { countPersonalData, prepareText, redactPersonalData } from '../policy';
import { assessUsefulness, MIN_WORDS } from '../quality';
import { withoutRosterRows } from '../roster';

const lessonKa = [
  'გაკვეთილი 4: ფერების თეორია დიზაინში.',
  'ფერთა წრე გვაჩვენებს, როგორ უკავშირდება ფერები ერთმანეთს. ძირითადი ფერებია წითელი, ყვითელი და ლურჯი, მათი შერევით კი მეორადი ფერები მიიღება.',
  'კონტრასტი მნიშვნელოვანია წაკითხვადობისთვის: მუქი ტექსტი ღია ფონზე ყოველთვის უკეთ იკითხება, ვიდრე ორი ახლო ტონი ერთად.',
  'დავალება: შეარჩიეთ სამი ფერის პალიტრა თქვენი პროექტისთვის, ახსენით არჩევანი და შეამოწმეთ კონტრასტი ონლაინ ინსტრუმენტით. მასწავლებელი: nino@example.ge, ტელ: 599 12 34 56.',
].join('\n\n');
const lessonEn = [
  'Week 2: Variables and functions in JavaScript.',
  'A variable stores a value under a name so that the rest of the program can use it. Prefer const, and use let only when the value must change later.',
  'A function groups steps that belong together. Give it a clear name, keep it short and return a value instead of changing variables outside of it.',
  'Exercise: write a function that takes a list of prices and returns the total with VAT, then call it with three different lists and print each result.',
].join('\n\n');

describe('assessUsefulness', () => {
  it('lets real lessons through, including one with the teacher’s contact line', () => {
    expect(assessUsefulness(lessonKa)).toBeNull();
    expect(assessUsefulness(lessonEn)).toBeNull();
  });

  it('lets a book with a table of contents through (page numbers only go up)', () => {
    const contents = ['კურსის შესავალი 3', 'ფერთა წრე 7', 'კონტრასტი და ტონი 12', 'ტიპოგრაფიის საფუძვლები 18', 'ბადე და კომპოზიცია 25', 'ლოგოს ესკიზი 31', 'ბრენდის წიგნი 40', 'პრაქტიკული დავალებები 47', 'საბეჭდი მასალა 52', 'გამოყენებული ლიტერატურა 60'];
    const chapters = Array.from({ length: 30 }, (_, i) => `თავი ${i + 1}. ${lessonKa.split('\n\n')[1 + (i % 2)]}`);
    expect(assessUsefulness([...contents, ...chapters].join('\n'))).toBeNull();
  });

  it('drops a grade sheet (ROSTER)', () => {
    const names = ['Nino Beridze', 'Giorgi Kapanadze', 'Ana Gelashvili', 'Luka Maisuradze', 'Mariam Japaridze', 'Dato Khutsishvili', 'Elene Tsiklauri', 'Saba Lomidze', 'Tamar Bakradze', 'Nika Chkheidze', 'Salome Kavtaradze', 'Irakli Gogia', 'Keti Nozadze', 'Zura Tabatadze', 'Lika Samkharadze', 'Giga Tsertsvadze', 'Ia Meladze', 'Beka Kvaratskhelia', 'Maka Janelidze', 'Oto Berishvili', 'Nato Ghlonti', 'Vakho Razmadze', 'Eka Pkhakadze', 'Tato Zarandia', 'Sopho Kiknadze', 'Rati Mchedlishvili', 'Khatia Burjanadze', 'Shota Giorgadze', 'Lela Chanturia', 'Beso Todua'];
    const mark = (i: number, k = 0) => 51 + ((i * 17 + k * 29) % 50);
    const layouts: Array<(n: string, i: number) => string> = [
      (n, i) => `${i + 1}. ${n} - ${50 + i}/100`,
      (n, i) => `${n}: ${70 + (i % 30)}%`,
      (n, i) => `${i + 1} | ${n} | ${mark(i)}`, // xlsx (fileExtractors joins the cells with " | ")
      (n, i) => `${i + 1} | ${n.replace(' ', ' | ')} | ${mark(i)} | ${mark(i, 1)} | ${mark(i, 2)}`,
      (n, i) => `${i + 1},${n.replace(' ', ',')},${mark(i)}`, // csv
      (n, i) => `${i + 1} ${n} ${mark(i)} ${mark(i, 1)}`, // tsv
      (n, i) => `${i + 1}. ${n[0]}. ${n.split(' ')[1]} ${mark(i)}`, // "N. Beridze 85"
      (n, i) => `${n} ${i % 3 ? '+' : '-'} + ${i % 2 ? '+' : '-'}`, // attendance
      (n) => `${n}, 599 123 456`, // parents' phones
      (n, i) => `${i + 1} ${n} ${mark(i)} ${mark(i, 1)} ${mark(i) + mark(i, 1)}`, // with a total above 100
      (n, i) => `${n} | ${mark(i)} | ${mark(i, 1)} | ${(mark(i) + mark(i, 1)) / 3}`, // xlsx average, a raw float
      (n, i) => `${i + 1},"${n.split(' ').reverse().join(', ')}",${mark(i)}`, // quoted csv
      (n, i) => `${i + 1}${n}${mark(i)}`, // ods: the cells run together
      (n, i) => `${n} ${Array.from({ length: 22 }, (_, k) => ((i + k) % 5 ? '+' : '-')).join(' ')}`, // a month of attendance
      (n, i) => `${n} | ${51 + i}`, // sorted by mark in a table: not page numbers
    ];
    for (const layout of layouts) expect([layout('Nino Beridze', 0), assessUsefulness(names.map(layout).join('\n'))]).toEqual([layout('Nino Beridze', 0), expect.stringMatching(/^(ROSTER|PERSONAL_DATA|NOT_PROSE)$/)]);
    // As an appendix of a long, otherwise good syllabus: the syllabus stays, the students go.
    const syllabus = Array.from({ length: 60 }, (_, i) => `${i + 1}. ${lessonEn.split('\n\n')[1 + (i % 3)]}`);
    for (const layout of layouts) {
      const text = [...syllabus, 'Results', ...names.slice(0, 10).map(layout)].join('\n');
      expect(assessUsefulness(text)).toBeNull();
      expect(withoutRosterRows(text)).toBe([...syllabus, 'Results'].join('\n'));
    }
  });

  it('leaves a text without a register exactly as it is (its fingerprint must not change)', () => {
    const slides = ['VISUAL BALANCE', 'COLOR PALETTE', 'NEGATIVE SPACE', 'BRAND VOICE', 'TYPE SCALE', 'IMAGE SIZE', 'LOGO GRID', 'FINAL GRADE', 'Export to PDF'];
    for (const text of [lessonKa, `${lessonEn}\r\n\r\n${slides.join('\r\n')}`]) {
      expect(withoutRosterRows(text)).toBe(text);
      expect(assessUsefulness(text)).toBeNull();
    }
  });

  it('keeps a lesson with a budget table: amounts are not marks', () => {
    const budget = ['Office rent | 800', 'Social media ads | 450', 'Printed flyers | 120', 'Team salaries | 950', 'Web hosting | 140', 'Photo shoot | 300', 'Travel costs | 210', 'Event stand | 600', 'Phone bills | 130'];
    expect(assessUsefulness([lessonEn, ...budget].join('\n'))).toBeNull();
  });

  it('drops a contact list or class register (PERSONAL_DATA)', () => {
    const list = Array.from({ length: 15 }, (_, i) => `მოსწავლე ${i + 1}, მშობლის ელფოსტა parent${i}@example.ge, ტელეფონი +995 599 1${i % 10} 2${i % 10} 3${i % 10}, შეხვედრა პარასკევს`).join('\n');
    expect(assessUsefulness(list)).toBe('PERSONAL_DATA');
  });

  it('drops a number table (NOT_PROSE)', () => {
    const table = Array.from({ length: 40 }, (_, r) => Array.from({ length: 8 }, (_, c) => ((r * 7 + c * 13) % 97).toString().padStart(2, '0')).join(' | ')).join('\n');
    expect(assessUsefulness(`Scores ${table}`)).toBe('NOT_PROSE');
  });

  it('drops a broken extraction (UNREADABLE) and a stray line (NOT_ENOUGH_TEXT)', () => {
    expect(assessUsefulness(`${lessonEn} ${'Ã©Ã¨â€™'.repeat(80)}`)).toBe('UNREADABLE');
    expect(assessUsefulness(`${lessonEn.slice(0, 300)} \uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD`)).toBe('UNREADABLE');
    expect(assessUsefulness(Buffer.from(lessonKa, 'utf8').toString('latin1'))).toBe('UNREADABLE'); // Georgian read as one-byte text
    expect(assessUsefulness(new TextDecoder('windows-1252').decode(Buffer.from(lessonKa, 'utf8')))).toBe('UNREADABLE');
    expect(assessUsefulness('სათაური: მეორე კვირის მასალა')).toBe('NOT_ENOUGH_TEXT');
    expect(assessUsefulness('   ')).toBe('NOT_ENOUGH_TEXT');
    expect(assessUsefulness(Array.from({ length: MIN_WORDS - 1 }, (_, i) => `სიტყვა${i}`).join(' '))).toBe('NOT_ENOUGH_TEXT');
  });

  it('drops a template repeated line by line (REPETITIVE)', () => {
    const form = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 'სახელი, გვარი: ______________ ხელმოწერა: ________ თარიღი: ________' : 'მოსწავლის მშობლის ან კანონიერი წარმომადგენლის თანხმობა ექსკურსიაზე')).join('\n');
    expect(assessUsefulness(form)).toBe('REPETITIVE');
  });
});

describe('hostile uploads', () => {
  it('stays fast on long unbroken runs (these patterns were quadratic: 10k characters took seconds and blocked the API)', () => {
    for (const run of ['ა'.repeat(20_000), 'ა.'.repeat(10_000), 'ა-'.repeat(10_000), ' '.repeat(20_000), `ნინო ბერიძე ${'85 '.repeat(7_000)}x!`, 'a'.repeat(60_000), 'TOKEN'.repeat(12_000), `TOKEN${' '.repeat(60_000)}`, 'eyJabcdefgh-'.repeat(5_000), ('-----BEGIN ' + 'PRIVATE KEY-----').repeat(3_000)]) {
      const started = Date.now();
      assessUsefulness(`${lessonKa}\n${run}!`);
      prepareText(withoutRosterRows(`${lessonKa}\n${run}!`));
      expect(Date.now() - started).toBeLessThan(1500);
    }
  });
});

describe('countPersonalData', () => {
  it('finds both of two addresses glued together', () => {
    expect(redactPersonalData('a@example.ge-b@example.ge')).not.toMatch(/@/);
  });

  it('counts one international phone number once, not once per matching pattern', () => {
    expect(countPersonalData('ტელ: +995 599 12 34 56')).toBe(1);
    expect(countPersonalData('a@b.ge, 599123456, 01024012345')).toBe(3);
    expect(countPersonalData('599 123 456; 995599123456; 577-12-34-56; პ/ნ 010 240 12345')).toBe(4);
    expect(countPersonalData('ბაზარი 500 000 000 ლარი, ფასი 550 ან 600, 1914-1918 და 1939-1945 წლები')).toBe(0);
    expect(countPersonalData('font-weight: 400 500 600 700 800; იანვარი 520 480 610')).toBe(0);
    expect(countPersonalData('რენესანსი 1400-1600 წლებში, π ≈ 3.14159265358')).toBe(0);
  });
});
