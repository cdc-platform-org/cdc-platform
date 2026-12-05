/**
 * UI strings of the extension (overlay on the Office page + side panel), ka and en.
 * Lesson text lives in the lesson JSON, not here.
 */
import type { Lang } from '../lessons/types';

const STRINGS = {
  step: { ka: 'ნაბიჯი', en: 'Step' },
  back: { ka: 'უკან', en: 'Back' },
  skip: { ka: 'გამოტოვება', en: 'Skip' },
  next: { ka: 'შემდეგი', en: 'Next' },
  close: { ka: 'დახურვა', en: 'Close' },
  voice: { ka: 'ხმა', en: 'Voice' },
  iDidIt: { ka: 'გავაკეთე', en: 'I did it' },
  notFoundTitle: { ka: 'ღილაკს ვერ ვპოულობ ეკრანზე', en: "I can't find the button on screen" },
  notFoundBody: { ka: 'შეიძლება ფანჯარა ვიწროა ან სხვა ჩანართია გახსნილი. აი, როგორ გამოიყურება:', en: 'The window may be narrow or another tab is open. Here is what to look for:' },
  wrongClick: { ka: 'თითქმის! დააჭირე მონიშნულ ღილაკს — ხელი გაჩვენებს სად.', en: 'Almost! Click the highlighted button — the hand shows where.' },
  lessonDone: { ka: 'გაკვეთილი დასრულდა', en: 'Lesson complete' },
  practice: { ka: 'პრაქტიკა', en: 'Practice' },
  check: { ka: 'შემოწმება', en: 'Check' },
  needHelp: { ka: 'დახმარება', en: 'Help me' },
  showMeWhere: { ka: 'მაჩვენე სად', en: 'Show me where' },
  showAnswer: { ka: 'პასუხის ნახვა', en: 'Show answer' },
  passed: { ka: 'სწორია! პრაქტიკა ჩაბარებულია.', en: 'Correct! Practice passed.' },
  notYet: { ka: 'ჯერ არა. სცადე კიდევ ერთხელ.', en: 'Not yet. Try once more.' },
  selectCellFirst: { ka: 'ჯერ მონიშნე უჯრა', en: 'First select cell' },
  cantRead: { ka: 'ცხრილს ვერ ვკითხულობ. დარწმუნდი, რომ Excel-ის ფაილი გახსნილია რედაქტირების რეჟიმში.', en: "I can't read the sheet. Make sure the Excel file is open for editing." },
  answer: { ka: 'პასუხი', en: 'Answer' },
  similar: { ka: 'მსგავსი დავალება', en: 'Similar task' },
  askTutor: { ka: 'ჰკითხე დამხმარეს', en: 'Ask the tutor' },
  askPlaceholder: { ka: 'მაგ.: როგორ შევკრიბო სვეტი?', en: 'e.g. How do I add up a column?' },
  showMe: { ka: 'მაჩვენე', en: 'Show me' },
  mockNote: { ka: 'სადემონსტრაციო პასუხები (სერვერი ჯერ არ არის ჩართული).', en: 'Demo answers (server not connected yet).' },
  chatError: { ka: 'ახლა ვერ ვპასუხობ. სცადე მოგვიანებით.', en: "I can't answer right now. Please try later." },
  limitReached: { ka: 'დღევანდელი უფასო კითხვები ამოიწურა.', en: "Today's free questions are used up." },
  thinking: { ka: 'ვფიქრობ…', en: 'Thinking…' },
  openLessons: { ka: 'გაკვეთილები', en: 'Lessons' },
  sources: { ka: 'წყაროები', en: 'Sources' },
  helpful: { ka: 'დამეხმარა', en: 'Helpful' },
  notHelpful: { ka: 'არ დამეხმარა', en: 'Not helpful' },
  thanks: { ka: 'მადლობა შეფასებისთვის!', en: 'Thanks for the feedback!' },
  authError: { ka: 'CDC-ში შესვლა ამოიწურა. შედი თავიდან პარამეტრებში.', en: 'Your CDC sign-in expired. Sign in again in Settings.' },
} as const;

export type StringKey = keyof typeof STRINGS;

export function tr(key: StringKey, lang: Lang): string {
  return STRINGS[key][lang] ?? STRINGS[key].en;
}
