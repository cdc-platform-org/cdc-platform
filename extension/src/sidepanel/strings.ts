/** Side-panel UI strings (ka/en). Overlay strings are in shared/i18n.ts. */
import type { Lang, OfficeApp, Level } from '../lessons/types';

const S = {
  brand: { ka: 'CDC Office დამხმარე', en: 'CDC Office Tutor' },
  tabLessons: { ka: 'გაკვეთილები', en: 'Lessons' },
  tabChat: { ka: 'დახმარება', en: 'Help chat' },
  tabSettings: { ka: 'პარამეტრები', en: 'Settings' },
  searchLabel: { ka: 'რისი გაკეთება გინდა?', en: 'What do you want to do?' },
  searchPlaceholder: { ka: 'მაგ.: ჯამი, დალაგება, დიაგრამა', en: 'e.g. sum, sort, chart' },
  noResults: { ka: 'ვერაფერი ვიპოვე. სცადე სხვა სიტყვა.', en: 'Nothing found. Try another word.' },
  progress: { ka: 'პროგრესი', en: 'Progress' },
  start: { ka: 'დაწყება ეკრანზე', en: 'Start on the page' },
  openApp: { ka: 'გახსენი', en: 'Open' },
  back: { ka: 'უკან', en: 'Back' },
  steps: { ka: 'ნაბიჯები', en: 'Steps' },
  practice: { ka: 'პრაქტიკა', en: 'Practice' },
  done: { ka: 'გავლილია', en: 'Done' },
  practicePassed: { ka: 'პრაქტიკა ჩაბარებულია', en: 'Practice passed' },
  noPage: {
    ka: 'ამ ჩანართში Office არ არის გახსნილი. გახსენი ქვემოთ ღილაკით და მერე ისევ დააჭირე „დაწყებას“. ნაბიჯები აქაც შეგიძლია წაიკითხო.',
    en: 'No Office page is open in this tab. Open it with the button below, then press Start again. You can also read the steps here.',
  },
  started: { ka: 'გაკვეთილი დაიწყო — შეხედე გვერდს, ხელი გაჩვენებს.', en: 'Lesson started — look at the page, the hand will guide you.' },
  lang: { ka: 'ენა', en: 'Language' },
  voice: { ka: 'ხმოვანი კითხვა (სადაც ჩანაწერია)', en: 'Voice narration (where recorded)' },
  apiBase: { ka: 'CDC API მისამართი (სურვილისამებრ)', en: 'CDC API address (optional)' },
  apiToken: { ka: 'CDC წვდომის ტოკენი', en: 'CDC access token' },
  apiHelp: {
    ka: 'ცარიელი = სადემონსტრაციო პასუხები, ინტერნეტის და ხარჯის გარეშე. ტოკენი ინახება მხოლოდ ამ ბრაუზერში.',
    en: 'Empty = demo answers, no network and no cost. The token stays in this browser only.',
  },
  save: { ka: 'შენახვა', en: 'Save' },
  saved: { ka: 'შენახულია', en: 'Saved' },
  permissionDenied: { ka: 'ბრაუზერმა ამ მისამართზე წვდომა არ დაუშვა.', en: 'The browser did not allow access to that address.' },
  badToken: { ka: 'აქ მხოლოდ გაფართოების ტოკენი (ot_…) ჩაიწერება.', en: 'Only an extension token (ot_…) goes here.' },
  badUrl: { ka: 'მისამართი უნდა იწყებოდეს https://-ით.', en: 'The address must start with https://.' },
  chatIntro: {
    ka: 'დაწერე, რა გინდა გააკეთო ან რა შეცდომა ხედავ. თუ Excel გახსნილია, მონიშნულ უჯრასა და ფორმულას თავად წავიკითხავ.',
    en: 'Write what you want to do or which error you see. If Excel is open, I read the selected cell and formula myself.',
  },
  privacy: { ka: 'პაროლებს და ფაილის შიგთავსს არ ვკითხულობთ.', en: 'We never read passwords or file contents.' },
  signIn: { ka: 'შესვლა CDC ანგარიშით', en: 'Sign in with CDC' },
  signInHelp: {
    ka: 'შესვლის შემდეგ დამხმარე ნამდვილ, წყაროებით დადასტურებულ პასუხებს გაძლევს. გაიხსნება cdc.org.ge — დააჭირე იქ „დაკავშირებას“.',
    en: 'Once signed in, the tutor gives real answers backed by sources. cdc.org.ge opens — press Connect there.',
  },
  signedIn: { ka: 'შესული ხარ CDC ანგარიშით.', en: 'Signed in with your CDC account.' },
  signOut: { ka: 'გამოსვლა', en: 'Sign out' },
  advanced: { ka: 'დამატებით (დეველოპერებისთვის)', en: 'Advanced (for developers)' },
  openLesson: { ka: 'გაკვეთილის გახსნა', en: 'Open the lesson' },
} as const;

export type SKey = keyof typeof S;
export const s = (k: SKey, lang: Lang) => S[k][lang];

export const APP_LABEL: Record<OfficeApp, { ka: string; en: string }> = {
  start: { ka: 'დასაწყისი', en: 'Getting started' },
  excel: { ka: 'Excel', en: 'Excel' },
  word: { ka: 'Word', en: 'Word' },
  powerpoint: { ka: 'PowerPoint', en: 'PowerPoint' },
};

export const LEVEL_LABEL: Record<Level, { ka: string; en: string }> = {
  start: { ka: 'ნულიდან', en: 'From zero' },
  beginner: { ka: 'დამწყები', en: 'Beginner' },
  intermediate: { ka: 'საშუალო', en: 'Intermediate' },
};
