/**
 * Texts of the Code Studio front-end lab (FrontendLab.tsx) and its Aia guided tour (CodeStudioTour.tsx).
 * en/ka written by hand; every other site locale falls back to English, like the Design Studio tour (tourStrings.ts).
 * The teacher's user-facing name is Aia (ka: აია), see CLAUDE.md.
 */

export type TourStepId = 'intro' | 'tabs' | 'editor' | 'preview' | 'console' | 'autosave' | 'submit';

export interface CodeStudioStrings {
  preview: string;
  console: string;
  consoleEmpty: string;
  clearConsole: string;
  run: string;
  reset: string;
  resetConfirm: string;
  savedLocal: (time: string) => string;
  notSavedLocal: string;
  restored: string;
  submit: string;
  submitting: string;
  submitted: (time: string) => string;
  tooBig: (kb: number, max: number) => string;
  empty: string;
  submitFailed: string;
  notOpened: string;
  locked: string;
  size: (kb: number, max: number) => string;
  guide: string;
  stepOf: (n: number, total: number) => string;
  next: string;
  back: string;
  finish: string;
  close: string;
  task: string;
  steps: Record<TourStepId, { title: string; body: string }>;
  practice: {
    nudgeTitle: string;
    nudgeBody: string;
    nudgeStart: string;
    hint: string;
    idle: string;
    stepOf: (n: number, total: number) => string;
    runTitle: string;
    runBody: string;
    consoleTitle: string;
    consoleBody: string;
    doneTitle: string;
    doneBody: string;
    again: string;
  };
}

const EN: CodeStudioStrings = {
  preview: 'Live result',
  console: 'Console',
  consoleEmpty: 'console.log(...) output and errors appear here.',
  clearConsole: 'Clear',
  run: 'Run again',
  reset: 'Start over',
  resetConfirm: 'Replace your code with the starter example? Your draft on this device will be lost.',
  savedLocal: (time) => `Saved on this device · ${time}`,
  notSavedLocal: 'This browser does not allow saving drafts: hand in your work before closing the page.',
  restored: 'Your last draft on this device was restored.',
  submit: 'Save and hand in the assignment',
  submitting: 'Handing in...',
  submitted: (time) => `Handed in · ${time}`,
  tooBig: (kb, max) => `Your code is ${kb} KB; at most ${max} KB can be handed in. Remove unused parts and try again.`,
  empty: 'There is no code to hand in yet.',
  submitFailed: 'Could not hand in the work. Your draft is safe on this device; please try again.',
  notOpened: 'Open the lesson first, then hand in the work.',
  locked: 'This course is not open for new work right now.',
  size: (kb, max) => `${kb} / ${max} KB`,
  guide: 'Aia guide',
  stepOf: (n, total) => `Step ${n} of ${total}`,
  next: 'Next step',
  back: 'Back',
  finish: 'Finish',
  close: 'Close the guide',
  task: 'Your task from the lesson',
  steps: {
    intro: { title: 'Welcome to the Code Studio', body: 'Here you write a web page right in the browser: nothing to download or install. I will show you around in a few steps.' },
    tabs: { title: 'HTML, CSS and JavaScript', body: 'Switch between the three files here. HTML is the structure of the page, CSS its look, JavaScript its behaviour.' },
    editor: { title: 'Write your code', body: 'Type in this editor. The Tab key indents. Every change is applied to the result by itself.' },
    preview: { title: 'The live result', body: 'This is your page as a visitor sees it. It refreshes a moment after you stop typing.' },
    console: { title: 'The console', body: 'Messages from console.log and any JavaScript errors appear here, with the line number. Read it when something does not work.' },
    autosave: { title: 'Saved on your device', body: 'Every change is saved in this browser automatically, so closing the tab loses nothing. Nothing is sent to the server yet.' },
    submit: { title: 'Hand in the assignment', body: 'When the task is done, press this button: only then is your code sent to the lesson (up to 150 KB).' },
  },
  practice: {
    nudgeTitle: 'Time to practise',
    nudgeBody: 'You have watched the lesson. Open the Code Workspace below and start the practice task: the best way to remember it is to do it.',
    nudgeStart: 'Start practising',
    hint: "I'm stuck: give me a hint",
    idle: 'Stuck for a while? A hint will point you to the next step.',
    stepOf: (n, total) => `Hint ${n} of ${total}`,
    runTitle: 'Run it and look',
    runBody: 'Check the live result: does it look like the task asks? Compare it with the task, one point at a time.',
    consoleTitle: 'Read the console',
    consoleBody: 'Errors show up here with a line number. Read the first one: it usually names exactly what is wrong.',
    doneTitle: 'Still stuck?',
    doneBody: 'Go back to the task text and change one small thing at a time, running after each change. Ask Aia in the tutor chat if it still does not work.',
    again: 'Start the hints again',
  },
};

const KA: CodeStudioStrings = {
  preview: 'ცოცხალი შედეგი',
  console: 'კონსოლი',
  consoleEmpty: 'აქ გამოჩნდება console.log(...)-ის შედეგი და შეცდომები.',
  clearConsole: 'გასუფთავება',
  run: 'თავიდან გაშვება',
  reset: 'თავიდან დაწყება',
  resetConfirm: 'ჩავანაცვლო თქვენი კოდი საწყისი მაგალითით? ამ მოწყობილობაზე შენახული მონახაზი წაიშლება.',
  savedLocal: (time) => `შენახულია ამ მოწყობილობაზე · ${time}`,
  notSavedLocal: 'ეს ბრაუზერი მონახაზის შენახვის ნებას არ იძლევა: გვერდის დახურვამდე ჩააბარეთ ნამუშევარი.',
  restored: 'აღდგა თქვენი ბოლო მონახაზი ამ მოწყობილობიდან.',
  submit: 'დავალების შენახვა და ჩაბარება',
  submitting: 'იგზავნება...',
  submitted: (time) => `ჩაბარებულია · ${time}`,
  tooBig: (kb, max) => `თქვენი კოდი ${kb} KB-ია; ჩაბარება შეიძლება მაქსიმუმ ${max} KB-ის. წაშალეთ გამოუყენებელი ნაწილები და სცადეთ თავიდან.`,
  empty: 'ჩასაბარებელი კოდი ჯერ არ არის.',
  submitFailed: 'ნამუშევარი ვერ ჩაბარდა. მონახაზი ამ მოწყობილობაზე შენახულია; სცადეთ თავიდან.',
  notOpened: 'ჯერ გახსენით გაკვეთილი, შემდეგ ჩააბარეთ ნამუშევარი.',
  locked: 'ეს კურსი ახლა ახალ ნამუშევარს არ იღებს.',
  size: (kb, max) => `${kb} / ${max} KB`,
  guide: 'აიას გზამკვლევი',
  stepOf: (n, total) => `ნაბიჯი ${n} / ${total}`,
  next: 'შემდეგი ნაბიჯი',
  back: 'უკან',
  finish: 'დასრულება',
  close: 'გზამკვლევის დახურვა',
  task: 'თქვენი დავალება გაკვეთილიდან',
  steps: {
    intro: { title: 'კეთილი იყოს თქვენი მობრძანება კოდის სტუდიაში', body: 'აქ ვებგვერდს პირდაპირ ბრაუზერში წერთ: არაფრის ჩამოწერა ან დაყენება არ გჭირდებათ. რამდენიმე ნაბიჯში ყველაფერს გაჩვენებთ.' },
    tabs: { title: 'HTML, CSS და JavaScript', body: 'აქ სამ ფაილს შორის გადაერთვებით. HTML გვერდის სტრუქტურაა, CSS — მისი იერსახე, JavaScript — ქცევა.' },
    editor: { title: 'დაწერეთ კოდი', body: 'წერეთ ამ რედაქტორში. Tab ღილაკი შეწევას აკეთებს. ყოველი ცვლილება შედეგზე თავისით აისახება.' },
    preview: { title: 'ცოცხალი შედეგი', body: 'ესაა თქვენი გვერდი ისე, როგორც მნახველი ხედავს. ბეჭდვის შეწყვეტიდან ერთ წამში განახლდება.' },
    console: { title: 'კონსოლი', body: 'აქ ჩნდება console.log-ის შეტყობინებები და JavaScript-ის შეცდომები ხაზის ნომრით. როცა რამე არ მუშაობს, აქ ჩაიხედეთ.' },
    autosave: { title: 'ინახება თქვენს მოწყობილობაზე', body: 'ყოველი ცვლილება ავტომატურად ინახება ამ ბრაუზერში, ასე რომ ჩანართის დახურვით არაფერი იკარგება. სერვერზე ჯერ არაფერი იგზავნება.' },
    submit: { title: 'დავალების ჩაბარება', body: 'როცა დავალებას დაასრულებთ, დააჭირეთ ამ ღილაკს: მხოლოდ მაშინ გაიგზავნება კოდი გაკვეთილზე (მაქსიმუმ 150 KB).' },
  },
  practice: {
    nudgeTitle: 'პრაქტიკის დროა',
    nudgeBody: 'გაკვეთილი ნახე. გახსენი ქვემოთ კოდის სამუშაო სივრცე და დაიწყე პრაქტიკული დავალება: საუკეთესოდ ის გახსოვს, რასაც თვითონ აკეთებ.',
    nudgeStart: 'პრაქტიკის დაწყება',
    hint: 'გავჭედე: მინიშნება მინდა',
    idle: 'დიდი ხანია გაჭედილხარ? მინიშნება შემდეგ ნაბიჯზე მიგითითებს.',
    stepOf: (n, total) => `მინიშნება ${n} / ${total}`,
    runTitle: 'გაუშვი და ნახე',
    runBody: 'შეხედე ცოცხალ შედეგს: ისეთია, როგორსაც დავალება ითხოვს? შეადარე დავალებას პუნქტ-პუნქტად.',
    consoleTitle: 'წაიკითხე კონსოლი',
    consoleBody: 'შეცდომები აქ ჩნდება ხაზის ნომრით. წაიკითხე პირველი: ის ჩვეულებრივ ზუსტად ასახელებს, რა არის არასწორი.',
    doneTitle: 'ისევ გაჭედილხარ?',
    doneBody: 'დაუბრუნდი დავალების ტექსტს და ერთ ჯერზე მხოლოდ ერთი პატარა რამ შეცვალე და ყოველი ცვლილების შემდეგ გაუშვი. თუ მაინც არ გამოდის, ჰკითხე აიას ჩატში.',
    again: 'მინიშნებების თავიდან დაწყება',
  },
};

export const codeStudioStrings = (lang: string): CodeStudioStrings => (lang === 'ka' ? KA : EN);
