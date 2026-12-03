/**
 * Bundled lesson catalog + "What do you want to do?" search.
 * Lessons are JSON in ./data (format: ./types.ts, contract: ./lesson.schema.json).
 * Adding a lesson = add a JSON file and list it here; tests validate every entry.
 */
import type { Lang, Lesson, OfficeApp } from './types';
import start00 from './data/start-00-where-to-start.json';
import excel01 from './data/excel-01-autosum.json';
import excel02 from './data/excel-02-sum-formula.json';
import excel03 from './data/excel-03-bold-fill.json';
import excel04 from './data/excel-04-sort.json';
import excel05 from './data/excel-05-column-chart.json';
import word01 from './data/word-01-bold-headings.json';
import word02 from './data/word-02-insert-picture.json';
import ppt01 from './data/ppt-01-new-slide-layout.json';

export const LESSONS: Lesson[] = [start00, excel01, excel02, excel03, excel04, excel05, word01, word02, ppt01] as Lesson[];

export const APP_ORDER: OfficeApp[] = ['start', 'excel', 'word', 'powerpoint'];

export function getLesson(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}

/** Lessons grouped by app (catalog order), each group sorted by level then order. */
export function groupByApp(lessons: Lesson[] = LESSONS): Array<{ app: OfficeApp; lessons: Lesson[] }> {
  const levelRank = { start: 0, beginner: 1, intermediate: 2 } as const;
  return APP_ORDER.map((app) => ({
    app,
    lessons: lessons
      .filter((l) => l.app === app)
      .sort((a, b) => levelRank[a.level] - levelRank[b.level] || a.order - b.order),
  })).filter((g) => g.lessons.length > 0);
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const GEORGIAN = /[ა-ჿ]/;
/** Georgian nouns end in a case vowel that verb forms drop: "მუქი" -> "მუქ", "ჯამი" -> "ჯამ". */
const stem = (word: string) => (GEORGIAN.test(word) ? word.replace(/[აეიოუ]$/, '') : word);

/**
 * Rank lessons for a free-text query: each query word scores against keywords (3),
 * title (2) and summary (1) in both languages; prefix matches count so "დალაგ" finds "დალაგება".
 */
export function searchLessons(query: string, lessons: Lesson[] = LESSONS): Lesson[] {
  const words = norm(query).split(' ').filter((w) => w.length >= 2);
  if (!words.length) return [];
  const scored = lessons.map((l) => {
    const kw = l.keywords.map(norm).join(' ').split(' ');
    const title = norm(`${l.title.ka} ${l.title.en}`).split(' ');
    const summary = norm(`${l.summary.ka} ${l.summary.en}`).split(' ');
    const hit = (pool: string[], w: string) =>
      pool.some((p) => {
        if (p === w || (w.length >= 3 && p.startsWith(w))) return true;
        // Georgian verbs wrap the stem: "გავამუქო" contains "მუქ" (from "მუქი").
        const st = stem(p);
        return st.length >= (GEORGIAN.test(st) ? 3 : 4) && w.includes(st);
      });
    let score = 0;
    for (const w of words) {
      if (hit(kw, w)) score += 3;
      if (hit(title, w)) score += 2;
      if (hit(summary, w)) score += 1;
    }
    return { l, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.l.order - b.l.order)
    .map((s) => s.l);
}

export const t = (text: { ka: string; en: string }, lang: Lang) => text[lang] || text.en;
