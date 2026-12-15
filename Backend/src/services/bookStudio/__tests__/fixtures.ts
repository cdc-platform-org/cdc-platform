/** Shared test fixtures for the Book Studio A1 suites: a sample Bible, known-good chapter text, and a scripted fake text model. */
import { Bible, bibleSchema } from '../../../schemas/bookStudioBible';
import { Block } from '../../../schemas/bookStudioManuscript';
import { TextModel } from '../pipeline/modelClient';

export function sampleBible(projectId: string, language: 'EN' | 'KA'): Bible {
  const ka = language === 'KA';
  return bibleSchema.parse({
    meta: { projectId, language, genre: 'productivity', schemaVersion: 1 },
    premise: { logline: ka ? 'როგორ დავგეგმოთ კვირა ისე, რომ ყველაფერს მოვასწროთ' : 'How to plan a week so everything gets done', uniqueClaim: ka ? 'მცირე ნაბიჯები' : 'Small steps', audience: ka ? 'დაკავებული პროფესიონალები' : 'busy professionals', tone: ka ? 'თბილი' : 'warm', themes: [] },
    world: { rules: [], glossary: [], locations: [], timeline: [], limits: [], dosAndDonts: [] },
    style: { voice: ka ? 'მეგობრული და კონკრეტული' : 'friendly and concrete', register: ka ? 'თანამედროვე ლიტერატურული' : 'plain modern', bannedPhrases: [], nameRegistry: [], preferredNative: [] },
    visual: { palette: [], cameraVocabulary: [], negativePrompts: [], bannedElements: [], typographyTokens: [] },
    characters: [{ id: 'mari', name: ka ? 'მარიამი' : 'Mari', role: ka ? 'მთავარი გმირი' : 'protagonist', ageAppearance: '34', physical: { hair: 'short dark hair', eyes: 'green', distinctiveMarks: ['a small scar on the chin'] } }],
  });
}

export const EN_PARAS = [
  'Early on Monday Mari wrote a new plan. It was short.',
  'The first step was the simplest one: she listed everything she had to finish during the whole week, from the tiny errands to the report that kept slipping. Then she added time.',
  'Many people start tasks but never finish them because they overestimate what a single day can hold and quietly accept too many requests. So Mari gave each task one hour. By Friday the result surprised her.',
  'Fewer tasks, more attention and clear deadlines were enough to finish the work on time. You can begin the same way. Try it today and see how much you finish. Remember that small steps also lead to big goals.',
];
export const KA_PARAS = [
  'დილით ადრე მარიამმა ახალი გეგმა დაწერა. პირველი ნაბიჯი ყველაზე მარტივი იყო: მან ფურცელზე ჩამოწერა ყველაფერი, რაც მთელი კვირის განმავლობაში უნდა გაეკეთებინა. შემდეგ სიას დაუმატა დრო.',
  'ბევრი ადამიანი საქმეს იწყებს, მაგრამ ვერ ასრულებს, რადგან წინასწარ არ აფასებს საკუთარ შესაძლებლობებს და ზედმეტ დავალებებს იღებს. ამიტომ მარიამმა თითოეულ საქმეს ერთი საათი დაუთმო. კვირის ბოლოს შედეგი გასაოცარი იყო.',
  'მეორე კვირას მარიამმა ახალი წესი დაამატა: ყოველ საღამოს ხუთ წუთს უთმობდა შედეგების გადახედვას. ასე ხედავდა, რა გამოუვიდა და რას სჭირდებოდა მეტი დრო. მცირე ჩვევამ დიდი სიმშვიდე მოიტანა. ამგვარად გეგმა ცოცხალი დოკუმენტი გახდა, რომელსაც ყოველდღე ასწორებდა.',
  'ნაკლები დავალება, მეტი ყურადღება და ნათელი ვადები საკმარისი აღმოჩნდა იმისთვის, რომ სამუშაო დროზე დასრულებულიყო. თქვენც შეგიძლიათ ასე დაიწყოთ. სცადეთ დღესვე და შეამოწმეთ, რამდენს მოასწრებთ. გახსოვდეთ, მცირე ნაბიჯებიც მიგიყვანთ დიდ მიზნამდე.',
];

export function chapterJson(language: 'EN' | 'KA', overrideParas?: string[]): string {
  const paras = overrideParas ?? (language === 'KA' ? KA_PARAS : EN_PARAS);
  const blocks: Block[] = [
    { type: 'heading', level: 2, text: language === 'KA' ? 'დღის გეგმა' : 'The weekly plan' },
    ...paras.map((text): Block => ({ type: 'para', text })),
    { type: 'exercise', title: language === 'KA' ? 'სავარჯიშო' : 'Exercise', steps: [language === 'KA' ? 'ჩამოწერე შვიდი საქმე.' : 'Write down seven tasks.'] },
  ];
  return JSON.stringify({ blocks });
}

export const outlineJson = (language: 'EN' | 'KA', chapters = 3) => JSON.stringify({
  title: language === 'KA' ? 'კვირა გეგმით' : 'The Planned Week',
  chapters: Array.from({ length: chapters }, (_, i) => ({
    number: i + 1, title: language === 'KA' ? `თავი ${i + 1}` : `Chapter ${i + 1}`, summary: language === 'KA' ? 'მოკლე შინაარსი ქართულად' : 'A short summary of the chapter',
    beats: language === 'KA' ? ['პირველი ნაწილი', 'მეორე ნაწილი'] : ['first part', 'second part'], targetWords: 200, hasExercise: true,
  })),
});

/** Scripted model: returns queued answers in order (a string, or an Error to throw) and records every prompt. */
export class FakeModel implements TextModel {
  prompts: string[] = [];
  /** Runs before the Nth call (1-based) answers: lets a test do something while the model is 'working' (e.g. an approval). */
  hooks: Record<number, () => Promise<void>> = {};
  constructor(private queue: Array<string | Error>, private usage = { promptTokens: 1000, completionTokens: 500 }) {}
  async complete(prompt: string) {
    this.prompts.push(prompt);
    await this.hooks[this.prompts.length]?.();
    const next = this.queue.shift();
    if (next === undefined) throw new Error('FakeModel: queue exhausted');
    if (next instanceof Error) throw next;
    return { text: next, ...this.usage };
  }
}
