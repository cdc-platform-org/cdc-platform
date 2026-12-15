/**
 * Book Studio Phase A0 spike: build EN and KA interior + KDP wrap-cover fixtures with Typst and run them through the
 * PDF preflight. Usage (from Backend/):
 *   TYPST_BIN=<path to typst.exe> SPIKE_OUT=<empty dir> npx ts-node --transpile-only scripts/bookStudioSpike.ts
 * Writes PDFs, a report.json and a summary to SPIKE_OUT (default: <tmp>/book-studio-spike). Typst is NOT part of the repo or
 * the Docker image yet; this script only runs it as an external binary on our own fixture files. No network, no AI calls.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { PDFParse } from 'pdf-parse';
import { woffToSfnt } from '../src/services/childrensBook/woffToSfnt';
import {
  barcodeZone, coverDimensions, interiorPageSize, KDP_BLEED_IN, minOuterMargin, spineTextAllowed, stabilizePageCount, KDP_TRIMS,
  TrimPreset, PaperType,
} from '../src/services/bookStudio/kdp/kdpSpecs';
import { inspectPdf } from '../src/services/bookStudio/preflight/pdfInspect';
import { checkCover, checkInterior, Issue } from '../src/services/bookStudio/preflight/rules';

const TYPST = process.env.TYPST_BIN;
if (!TYPST || !fs.existsSync(TYPST)) throw new Error('Set TYPST_BIN to the typst executable');
const OUT = process.env.SPIKE_OUT || path.join(os.tmpdir(), 'book-studio-spike');
const TEMPLATES = path.join(__dirname, '..', 'assets', 'book-studio', 'typst');
const FONT_PKG = (p: string) => path.join(path.dirname(require.resolve(`@fontsource/${p}/package.json`)), 'files');
const SOURCE_DATE_EPOCH = '1765800000'; // pins PDF creation date so identical input gives an identical file

const FONT_FILES: Array<[string, string]> = [
  ['literata', 'literata-latin-400-normal'], ['literata', 'literata-latin-700-normal'], ['literata', 'literata-latin-400-italic'],
  ['noto-serif-georgian', 'noto-serif-georgian-georgian-400-normal'], ['noto-serif-georgian', 'noto-serif-georgian-georgian-700-normal'],
  ['firago', 'firago-latin-400-normal'], ['firago', 'firago-latin-700-normal'],
];

const TEXT = {
  en: {
    title: 'The Calm Workday', subtitle: 'Three habits for focused, unhurried work', author: 'Studio Fixture', tocTitle: 'Contents', calloutTitle: 'Try this',
    copyright: 'Fixture text for typesetting tests only. Not a published book.', back: 'A short, practical guide to planning your day, protecting your attention and finishing what matters.',
    chapters: ['Start with one honest list', 'Protect the first hour', 'Finish, then rest'],
    paras: [
      'Every good day begins with a small decision about what truly matters. Most of us start the opposite way: we open a screen, and the day begins to happen to us before we have said a word to it.',
      'Write down three tasks, no more. Put a time next to each one. A list that fits on a sticky note is a list you will actually look at, and a plan you look at is a plan that can change as the hours move.',
      'Interruptions are not an enemy to be defeated; they are a fact to be scheduled. Decide when you will answer messages, and the rest of the day quietly becomes yours again, one uninterrupted stretch at a time.',
      'When the work is finished, say so out loud. Close the laptop, wash a cup, step outside. Rest is not the reward for finishing; it is the part of the work that makes tomorrow possible.',
    ],
    callout: 'Set a ten-minute timer, write the three tasks that would make today a success, and put the list where you will see it first.',
  },
  ka: {
    title: 'მშვიდი სამუშაო დღე', subtitle: 'სამი ჩვევა კონცენტრირებული და დაუმარცხებელი მუშაობისთვის', author: 'ფიქსტურა', tocTitle: 'სარჩევი', calloutTitle: 'სცადე',
    copyright: 'ტექსტი მხოლოდ ტიპოგრაფიული ტესტებისთვისაა. ეს გამოცემული წიგნი არ არის.', back: 'მოკლე, პრაქტიკული გზამკვლევი: როგორ დაგეგმო დღე, დაიცვა ყურადღება და დაასრულო ის, რაც მართლაც მნიშვნელოვანია.',
    chapters: ['დაიწყე ერთი გულწრფელი სიით', 'დაიცავი პირველი საათი', 'დაასრულე და დაისვენე'],
    paras: [
      'ყოველი კარგი დღე იწყება პატარა გადაწყვეტილებით იმის შესახებ, რაც ნამდვილად მნიშვნელოვანია. უმრავლესობა პირიქით იწყებს: ვხსნით ეკრანს და დღე ჩვენზე ადრე იწყებს მოქმედებას, სანამ ერთი სიტყვაც კი ვუთხარით.',
      'ჩაიწერე სამი საქმე და არა მეტი. თითოეულს გვერდით დრო მიუწერე. სია, რომელიც სტიკერზე ეტევა, ისეთი სიაა, რომელსაც მართლაც შეხედავ, ხოლო გეგმა, რომელსაც უყურებ, საათების განმავლობაში შეიძლება შეიცვალოს.',
      'შეფერხებები მტერი კი არ არის, რომელიც უნდა დავამარცხოთ; ეს ფაქტია, რომელიც უნდა დავგეგმოთ. გადაწყვიტე, როდის უპასუხებ შეტყობინებებს, და დანარჩენი დღე ჩუმად ისევ შენი ხდება, უწყვეტი მონაკვეთების სახით.',
      'როცა საქმე დასრულებულია, ხმამაღლა თქვი ეს. დახურე ლეპტოპი, გარეცხე ჭიქა, გადი გარეთ. დასვენება დასრულების ჯილდო არ არის; ის სამუშაოს იმ ნაწილია, რომელიც ხვალინდელ დღეს შესაძლებელს ხდის.',
    ],
    callout: 'დააყენე ათწუთიანი ტაიმერი, ჩაწერე სამი საქმე, რომლებიც დღევანდელ დღეს წარმატებულს გახდის, და სია იქ დადე, სადაც პირველ რიგში დაინახავ.',
  },
} as const;

async function textOf(bytes: Uint8Array): Promise<string> {
  const parser = new PDFParse({ data: Buffer.from(bytes) });
  try { return (await parser.getText()).text; } finally { await parser.destroy(); }
}

function sha(buf: Buffer | Uint8Array) { return createHash('sha256').update(buf).digest('hex').slice(0, 16); }

function prepareFonts(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [pkg, base] of FONT_FILES) {
    const file = path.join(FONT_PKG(pkg), `${base}.woff`);
    fs.writeFileSync(path.join(dir, `${base}.ttf`), woffToSfnt(fs.readFileSync(file)));
  }
}

function typst(workDir: string, main: string, out: string) {
  const res = spawnSync(TYPST!, ['compile', '--root', workDir, '--font-path', path.join(OUT, 'fonts'), '--ignore-system-fonts', main, out], {
    cwd: workDir, encoding: 'utf8', env: { ...process.env, SOURCE_DATE_EPOCH },
  });
  if (res.status !== 0) throw new Error(`typst failed:\n${res.stderr}`);
  return res.stderr; // warnings (e.g. unknown font family) show up here
}

function chaptersFor(lang: 'en' | 'ka', repeat: number) {
  const t = TEXT[lang];
  return t.chapters.map((title, c) => ({
    title,
    paragraphs: Array.from({ length: 4 * repeat }, (_, i) => t.paras[(i + c) % t.paras.length]),
    callout: t.callout,
    sections: [1, 2].map((s) => ({ title: `${lang === 'ka' ? 'ნაწილი' : 'Part'} ${c + 1}.${s}`, paragraphs: Array.from({ length: 3 * repeat }, (_, i) => t.paras[(i + s) % t.paras.length]) })),
  }));
}

/** Page count straight from the PDF page-tree root (sync, so it can drive stabilizePageCount). */
function pageCountOf(bytes: Buffer): number {
  const m = /\/Type\s*\/Pages[\s\S]{0,200}?\/Count\s+(\d+)|\/Count\s+(\d+)[\s\S]{0,200}?\/Type\s*\/Pages/.exec(bytes.toString('latin1'));
  if (!m) throw new Error('cannot read page count');
  return Number(m[1] ?? m[2]);
}

/** Pads to an even page count and adds TrimBox/BleedBox (Typst writes only MediaBox). */
async function finalizeInterior(raw: Buffer, trim: TrimPreset, bleed: boolean): Promise<Buffer> {
  // updateMetadata:false — otherwise pdf-lib stamps the current time and the file is no longer reproducible.
  const doc = await PDFDocument.load(raw, { updateMetadata: false });
  const first = doc.getPage(0).getSize();
  while (doc.getPageCount() < 24 || doc.getPageCount() % 2 !== 0) doc.addPage([first.width, first.height]);
  const t = KDP_TRIMS[trim];
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    page.setBleedBox(0, 0, width, height);
    // Bleed sits outside, top and bottom only; the gutter side has none. Odd (recto) pages have the gutter on the left.
    const outside = bleed ? KDP_BLEED_IN * 72 : 0;
    const recto = doc.getPages().indexOf(page) % 2 === 0;
    page.setTrimBox(recto ? 0 : outside, outside, t.widthIn * 72, t.heightIn * 72);
  }
  return Buffer.from(await doc.save());
}

async function buildInterior(lang: 'en' | 'ka', trim: TrimPreset, bleed: boolean, repeat = 7, tag = '') {
  const t = TEXT[lang];
  const dir = path.join(OUT, `interior-${lang}${tag}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(TEMPLATES, 'interior.typ'), path.join(dir, 'main.typ'));
  const page = interiorPageSize(trim, bleed);
  const px = [Math.round(page.widthIn * 300), Math.round(page.heightIn * 300)];
  await sharp({ create: { width: px[0], height: px[1], channels: 3, background: '#5b3fa0' } })
    .composite([{ input: Buffer.from(`<svg width="${px[0]}" height="${px[1]}"><circle cx="${px[0] / 2}" cy="${px[1] * 0.45}" r="${px[0] * 0.3}" fill="#f4c542"/></svg>`) }])
    .jpeg({ quality: 90 }).toFile(path.join(dir, 'art.jpg'));

  let warnings = '';
  const build = (gutterIn: number) => {
    const cfg = {
      lang, title: t.title, subtitle: t.subtitle, copyright: t.copyright, tocTitle: t.tocTitle, calloutTitle: t.calloutTitle, artPage: true,
      pageWidthIn: page.widthIn, pageHeightIn: page.heightIn, bleedIn: bleed ? KDP_BLEED_IN : 0, gutterIn, outerMarginIn: Math.max(0.5, minOuterMargin(bleed)),
      chapters: chaptersFor(lang, repeat),
    };
    fs.writeFileSync(path.join(dir, 'cfg.json'), JSON.stringify(cfg));
    warnings = typst(dir, 'main.typ', 'raw.pdf');
    return fs.readFileSync(path.join(dir, 'raw.pdf'));
  };
  // The real page-count loop (plan §5.4): gutter tier <-> page count until stable.
  const settled = stabilizePageCount((g) => Math.max(24, pageCountOf(build(g))), 40);
  const final = await finalizeInterior(fs.readFileSync(path.join(dir, 'raw.pdf')), trim, bleed);
  fs.writeFileSync(path.join(dir, 'interior-kdp-print.pdf'), final);
  return { dir, final, settled, warnings };
}

async function buildCover(lang: 'en' | 'ka', trim: TrimPreset, paper: PaperType, pages: number) {
  const t = TEXT[lang];
  const dir = path.join(OUT, `cover-${lang}-${pages}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(TEMPLATES, 'cover.typ'), path.join(dir, 'main.typ'));
  const dims = coverDimensions(trim, pages, paper);
  await sharp({ create: { width: Math.round(dims.widthIn * 300), height: Math.round(dims.heightIn * 300), channels: 3, background: '#3a2a78' } }).jpeg({ quality: 90 }).toFile(path.join(dir, 'cover-art.jpg'));
  const cfg = {
    lang, ...dims, title: t.title, subtitle: t.subtitle, author: t.author, backHeadline: t.title, backBlurb: t.back,
    spineText: spineTextAllowed(pages), barcode: barcodeZone(trim),
  };
  fs.writeFileSync(path.join(dir, 'cfg.json'), JSON.stringify(cfg));
  const warnings = typst(dir, 'main.typ', 'cover-kdp-wrap.pdf');
  return { dir, bytes: fs.readFileSync(path.join(dir, 'cover-kdp-wrap.pdf')), dims, warnings };
}

const summary: Array<Record<string, unknown>> = [];
const record = (name: string, ok: boolean, detail: unknown) => { summary.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`, typeof detail === 'string' ? detail : JSON.stringify(detail)); };

async function main() {
  // Never wipe a directory this script did not create: SPIKE_OUT must be new/empty or carry our marker file.
  const marker = path.join(OUT, '.book-studio-spike');
  if (fs.existsSync(OUT) && fs.readdirSync(OUT).length > 0 && !fs.existsSync(marker)) throw new Error(`SPIKE_OUT ${OUT} is not empty and was not created by this script`);
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(marker, 'created by scripts/bookStudioSpike.ts\n');
  prepareFonts(path.join(OUT, 'fonts'));
  console.log('typst', spawnSync(TYPST!, ['--version'], { encoding: 'utf8' }).stdout.trim());

  for (const lang of ['en', 'ka'] as const) {
    const trim: TrimPreset = '6x9';
    const t0 = Date.now();
    const built = await buildInterior(lang, trim, true);
    const ms = Date.now() - t0;
    const report = await inspectPdf(built.final);
    const issues: Issue[] = checkInterior(report, { trim, bleed: true });
    record(`${lang} interior: preflight`, !issues.some((i) => i.severity === 'ERROR'), { pages: report.pageCount, gutterIn: built.settled.insideIn, iterations: built.settled.iterations, ms, issues });
    record(`${lang} interior: fonts embedded`, report.fonts.length > 0 && report.fonts.every((f) => f.embedded), report.fonts.map((f) => f.name));
    record(`${lang} interior: image ppi`, report.images.length > 0 && report.images.every((i) => i.ppi >= 299), report.images);
    record(`${lang} interior: TrimBox/BleedBox set`, report.pages.every((p) => p.hasTrimBox && p.hasBleedBox), `${report.pages.length} pages`);
    record(`${lang} interior: typst warnings`, built.warnings.trim() === '', built.warnings.trim().slice(0, 400) || 'none');
    const text = await textOf(built.final);
    const sample = TEXT[lang].paras[0].slice(0, 40);
    record(`${lang} interior: text round-trips (copy/paste)`, text.includes(sample) && text.includes(TEXT[lang].title), sample);
    // determinism: rebuild with the same inputs, expect identical bytes
    const again = await finalizeInterior(fs.readFileSync(path.join(built.dir, 'raw.pdf')), trim, true);
    typst(built.dir, 'main.typ', 'raw2.pdf');
    const second = await finalizeInterior(fs.readFileSync(path.join(built.dir, 'raw2.pdf')), trim, true);
    record(`${lang} interior: deterministic rebuild`, sha(again) === sha(second), { a: sha(again), b: sha(second) });

    for (const pages of [60, 100, 200, built.settled.pages]) {
      const cover = await buildCover(lang, trim, 'white', pages);
      const cReport = await inspectPdf(cover.bytes);
      const cIssues = checkCover(cReport, { trim, paper: 'white', interiorPages: pages });
      const ctext = await textOf(cover.bytes);
      const spineMarker = `${TEXT[lang].title}${TEXT[lang].author}`.replace(/\s+/g, '');
      const hasSpine = ctext.replace(/\s+/g, '').includes(spineMarker);
      record(`${lang} cover ${pages}pp: preflight + size`, !cIssues.some((i) => i.severity === 'ERROR'), { wh: [cReport.pages[0].widthIn, cReport.pages[0].heightIn], spineIn: cover.dims.spineIn, issues: cIssues });
      record(`${lang} cover ${pages}pp: spine text ${spineTextAllowed(pages) ? 'present' : 'absent'} (<79 pp rule)`, hasSpine === spineTextAllowed(pages), { hasSpine });
      record(`${lang} cover ${pages}pp: fonts embedded`, cReport.fonts.every((f) => f.embedded), cReport.fonts.map((f) => f.name));
      fs.copyFileSync(path.join(cover.dir, 'cover-kdp-wrap.pdf'), path.join(OUT, `cover-${lang}-${pages}pp.pdf`));
    }
    fs.copyFileSync(path.join(built.dir, 'interior-kdp-print.pdf'), path.join(OUT, `interior-${lang}.pdf`));
  }
  // Long book: crosses the 150-page tier so the gutter loop must widen the inside margin (0.375 -> 0.5 in).
  const long = await buildInterior('en', '6x9', true, 90, '-long');
  const lReport = await inspectPdf(long.final);
  const lIssues = checkInterior(lReport, { trim: '6x9', bleed: true });
  record('long book: gutter tier follows page count', lReport.pageCount > 150 && long.settled.insideIn === 0.5, { pages: lReport.pageCount, gutterIn: long.settled.insideIn, iterations: long.settled.iterations });
  record('long book: preflight', !lIssues.some((i) => i.severity === 'ERROR'), lIssues);
  // Paper thickness changes the spine (and so the wrap width) for the same page count.
  for (const paper of ['white', 'cream', 'premiumColor'] as PaperType[]) {
    const c = await buildCover('en', '6x9', paper, lReport.pageCount);
    const r = await inspectPdf(c.bytes);
    record(`cover ${paper} ${lReport.pageCount}pp: size`, checkCover(r, { trim: '6x9', paper, interiorPages: lReport.pageCount }).length === 0, { widthIn: r.pages[0].widthIn, spineIn: c.dims.spineIn });
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(summary, null, 2));
  const failed = summary.filter((r) => !r.ok);
  console.log(`\n${summary.length - failed.length}/${summary.length} checks passed -> ${OUT}`);
  process.exitCode = failed.length ? 1 : 0;
}

void main().catch((e) => { console.error(e); process.exit(1); });
