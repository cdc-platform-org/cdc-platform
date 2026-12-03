/**
 * Offline help-chat responder used while no CDC backend is configured (phase 1 default).
 * It costs nothing: Excel error codes get a fixed explanation, everything else is matched to
 * the closest bundled lesson, whose steps become the "Show me" action.
 * The real answers come from POST /api/office-tutor/chat (chat/client.ts decides which).
 */
import { LESSONS, searchLessons, t } from '../lessons';
import type { ChatRequest, ChatResponse } from './types';

const ERRORS: Array<{ code: RegExp; ka: string; en: string }> = [
  { code: /#DIV\/0!/, ka: '#DIV/0! ნიშნავს ნულზე გაყოფას: ფორმულა ყოფს ცარიელ ან 0-იან უჯრაზე. შეამოწმე გამყოფი უჯრა.', en: '#DIV/0! means division by zero: the formula divides by an empty or 0 cell. Check the divisor cell.' },
  { code: /#NAME\?/, ka: '#NAME? — Excel ფორმულის სახელს ვერ ცნობს. ხშირად ეს ბეჭდვის შეცდომაა (მაგ. SUMM) ან ტექსტს ბრჭყალები აკლია.', en: '#NAME? — Excel does not recognise a name in the formula. Usually a typo (e.g. SUMM) or text without quotes.' },
  { code: /#VALUE!/, ka: '#VALUE! — ფორმულა რიცხვს ელოდა, მაგრამ ტექსტი მიიღო. შეამოწმე, ხომ არ არის რიცხვი ტექსტად ჩაწერილი (მაგ. ჰარით).', en: '#VALUE! — the formula expected a number but got text. Check for numbers typed as text (e.g. with a space).' },
  { code: /#REF!/, ka: '#REF! — ფორმულა წაშლილ უჯრაზე მიუთითებს. დააბრუნე Ctrl+Z-ით ან ხელახლა მიუთითე დიაპაზონი.', en: '#REF! — the formula points to a deleted cell. Undo with Ctrl+Z or select the range again.' },
  { code: /#N\/A/, ka: '#N/A — საძიებო ფუნქციამ (მაგ. VLOOKUP/XLOOKUP) მნიშვნელობა ვერ იპოვა.', en: '#N/A — a lookup (e.g. VLOOKUP/XLOOKUP) could not find the value.' },
  { code: /^#+$/, ka: '#### ნიშნავს, რომ სვეტი ვიწროა. ორჯერ დააწკაპე სვეტის სათაურის მარჯვენა კიდეზე.', en: '#### means the column is too narrow. Double-click the right edge of the column header.' },
];

const BEGINNER = /(^|\s)0(\s|-|$)|ნულ|დასაწყ|დამწყ|მარტივ|დავალებ|ვისწავლ|მასწავლ|from zero|scratch|beginner|basics|simple task|teach me/i;

/** Ordered beginner lessons for the app the learner is in, with the first lesson's steps as "Show me". */
function beginnerPath(req: ChatRequest, pool: typeof LESSONS): ChatResponse {
  const lang = req.lang;
  const path = pool
    .filter((l) => l.level !== 'intermediate')
    .sort((a, b) => (a.app === 'start' ? -1 : 0) - (b.app === 'start' ? -1 : 0) || a.order - b.order)
    .slice(0, 6);
  const first = path.find((l) => l.app !== 'start' && l.steps.some((s) => s.target)) ?? path[0];
  const list = path.map((l, i) => `${i + 1}. ${t(l.title, lang)}`).join('\n');
  const head =
    lang === 'ka'
      ? 'დავიწყოთ ნულიდან. ეს გაკვეთილები ამ თანმიმდევრობით გაიარე — თითოეულს ბოლოს მარტივი დავალება აქვს, რომელსაც თავად შევამოწმებ:'
      : "Let's start from zero. Take these lessons in order — each ends with a simple task that I check for you:";
  const tail =
    lang === 'ka'
      ? `

დააჭირე „მაჩვენე“ და დავიწყოთ პირველით: „${t(first.title, lang)}“. სრული სია — ღილაკი „გაკვეთილები“ ზემოთ.`
      : `

Press "Show me" to start with "${t(first.title, lang)}". The full list is under the Lessons button above.`;
  const showMe = first.steps.slice(0, 6);
  return { answer: `${head}
${list}${tail}`, showMe, mock: true };
}

export function mockRespond(req: ChatRequest): ChatResponse {
  const lang = req.lang;
  const errText = `${req.visibleError ?? ''} ${req.formulaBarText ?? ''} ${req.question}`;
  const err = ERRORS.find((e) => e.code.test(errText.trim()) || errText.split(/\s+/).some((w) => e.code.test(w)));
  if (err) return { answer: err[lang], mock: true };

  if (req.formulaBarText && /^\s*[A-Z]+\(/i.test(req.formulaBarText) && !req.formulaBarText.trim().startsWith('=')) {
    return {
      answer: lang === 'ka' ? 'ფორმულა „=“ ნიშნით უნდა დაიწყოს — ახლა Excel მას ტექსტად თვლის.' : 'A formula must start with "=" — right now Excel treats it as text.',
      mock: true,
    };
  }

  const pool = req.app === 'other' ? LESSONS : LESSONS.filter((l) => l.app === req.app || l.app === 'start');
  const [best] = searchLessons(req.question, pool);
  // "Teach me from zero / give me simple tasks": answer with the beginner path, not a miss.
  if (!best || BEGINNER.test(req.question)) return beginnerPath(req, pool);
  const showMe = best.steps.filter((s) => s.target).slice(0, 6);
  const lead = lang === 'ka' ? `ამას გაკვეთილი „${t(best.title, lang)}“ გასწავლის.` : `The lesson "${t(best.title, lang)}" covers this.`;
  return {
    answer: `${lead} ${t(best.summary, lang)}${showMe.length ? (lang === 'ka' ? ' დააჭირე „მაჩვენე“ — ხელი გაჩვენებს ღილაკებს.' : ' Press "Show me" and the hand will point at the buttons.') : ''}`,
    ...(showMe.length ? { showMe } : {}),
    mock: true,
  };
}
