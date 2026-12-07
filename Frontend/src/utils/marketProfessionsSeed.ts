// Built-in starter list of the "professions the market asks for" block on the Aia home page: 5 professions per group, each with a
// complete-beginner explanation in Georgian and English. It is shown whenever GET /api/market-professions has nothing to show (the
// market agent has not published yet, or the API is down), so the block is never missing. Once the agent's list arrives it replaces this one.
// Texts are general and carry no figures, salaries or sources on purpose: nothing here can go out of date. Other site languages read English.
import type { MarketProfession } from './marketProfessions';

type Lang = 'ka' | 'en';
interface SeedText { title: string; shortSummary: string; whatItMeans: string; whatTheyDo: string }
interface Seed { slug: string; kind: MarketProfession['kind']; tags: string[]; ka: SeedText; en: SeedText }

const SEEDS: Seed[] = [
  {
    slug: 'ai-automation-specialist', kind: 'TRENDING', tags: ['ai automation', 'workflow tools', 'prompting'],
    ka: { title: 'AI ავტომატიზაციის სპეციალისტი', shortSummary: 'კომპანიებს ერთფეროვან სამუშაოს AI-ისა და მზა ინსტრუმენტების დახმარებით უმარტივებს.',
      whatItMeans: 'ეს ადამიანი ისე აწყობს სამუშაოს, რომ მოსაბეზრებელი, განმეორებადი საქმე კომპიუტერმა თვითონ შეასრულოს: მაგალითად, წერილებს თავისით დაახარისხოს ან ანგარიში თავისით მოამზადოს.',
      whatTheyDo: 'ესაუბრება გუნდს, ხვდება, რომელი საქმე ართმევს ყველაზე მეტ დროს, და მზა ინსტრუმენტებით აწყობს ავტომატურ ჯაჭვს. ამოწმებს, რომ ყველაფერი სწორად მუშაობს და საჭიროების შემთხვევაში ასწორებს. პროგრამირების ცოდნა დასაწყისში აუცილებელი არ არის.' },
    en: { title: 'AI automation specialist', shortSummary: 'Helps companies hand repetitive work over to AI and ready-made tools.',
      whatItMeans: 'This person sets up work so that boring, repeated tasks are done by the computer itself: for example sorting emails or preparing a report without anyone doing it by hand.',
      whatTheyDo: 'They talk to a team, find the task that eats the most time, and connect ready-made tools into an automatic chain. Then they test that it works and fix it when something changes. You do not need to code to start.' },
  },
  {
    slug: 'digital-marketer', kind: 'TRENDING', tags: ['social media marketing', 'content creation', 'analytics'],
    ka: { title: 'ციფრული მარკეტოლოგი', shortSummary: 'ინტერნეტში ეხმარება ბიზნესს, მიაღწიოს სწორ მომხმარებლამდე.',
      whatItMeans: 'ეს არის ადამიანი, რომელიც ბიზნესის შესახებ ინფორმაციას ინტერნეტში (სოციალურ ქსელებში, რეკლამებში, ძიებაში) ისე ავრცელებს, რომ ის სწორ ადამიანებს მიუვიდეს.',
      whatTheyDo: 'გეგმავს პოსტებსა და რეკლამებს, წერს ტექსტებს და ამზადებს სურათებს, შემდეგ კი უყურებს ციფრებს: რამდენმა ნახა, რამდენმა დააჭირა, რამდენმა იყიდა. იმას, რაც არ მუშაობს, ცვლის და რაც მუშაობს, აძლიერებს.' },
    en: { title: 'Digital marketer', shortSummary: 'Helps a business reach the right customers online.',
      whatItMeans: 'This person spreads the word about a business on the internet (social media, ads, search) so that it reaches the people who might want it.',
      whatTheyDo: 'They plan posts and ads, write the texts and prepare the pictures, then read the numbers: how many saw it, clicked it, bought. They change what does not work and do more of what does.' },
  },
  {
    slug: 'graphic-designer', kind: 'TRENDING', tags: ['graphic design', 'ai image tools', 'branding'],
    ka: { title: 'გრაფიკული დიზაინერი', shortSummary: 'ქმნის ლოგოებს, პოსტერებსა და სოციალური ქსელის ვიზუალებს, ახლა უკვე AI-ის დახმარებით.',
      whatItMeans: 'დიზაინერი ქმნის იმას, რასაც ადამიანები ხედავენ: ლოგოს, აფიშას, ბანერს, პოსტის სურათს. კარგი დიზაინი ბიზნესს გასაგებსა და დასამახსოვრებელს ხდის.',
      whatTheyDo: 'იღებს დავალებას, მაგალითად „გვჭირდება ახალი მენიუ“, ეძებს იდეებს და ამზადებს რამდენიმე ვარიანტს დიზაინის პროგრამაში. AI-ის ინსტრუმენტებით სწრაფად ქმნის ესკიზებს, შემდეგ ხელით ასწორებს და კლიენტს უგზავნის.' },
    en: { title: 'Graphic designer', shortSummary: 'Creates logos, posters and social media visuals, today with the help of AI.',
      whatItMeans: 'A designer makes what people see: a logo, a poster, a banner, a post picture. Good design makes a business clear and memorable.',
      whatTheyDo: 'They get a brief such as "we need a new menu", collect ideas and prepare a few versions in a design program. AI tools help them sketch fast; then they refine by hand and send the result to the client.' },
  },
  {
    slug: 'web-developer', kind: 'TRENDING', tags: ['html css', 'javascript', 'website building'],
    ka: { title: 'ვებ-დეველოპერი', shortSummary: 'აშენებს ვებგვერდებს და ონლაინ აპლიკაციებს.',
      whatItMeans: 'ვებ-დეველოპერი ქმნის საიტებს, რომლებსაც ბრაუზერში ვხსნით: მაღაზიებს, ჯავშნის გვერდებს, პირად კაბინეტებს. ის კოდით წერს, რას დაინახავს და რას გააკეთებს მომხმარებელი.',
      whatTheyDo: 'იღებს დიზაინს ან იდეას, წერს კოდს, რომ გვერდი კომპიუტერზეც და ტელეფონზეც კარგად გამოჩნდეს, და აკავშირებს მას მონაცემებთან. ტესტავს, ასწორებს შეცდომებს და თანდათან ამატებს ახალ შესაძლებლობებს. AI-ის ასისტენტები კოდის წერაში ეხმარება.' },
    en: { title: 'Web developer', shortSummary: 'Builds websites and online apps.',
      whatItMeans: 'A web developer creates the sites we open in a browser: shops, booking pages, personal accounts. They write the code that decides what a visitor sees and what happens when they click.',
      whatTheyDo: 'They take a design or an idea, write code so the page looks right on a computer and a phone, and connect it to data. They test, fix mistakes and keep adding features. AI assistants help them write code faster.' },
  },
  {
    slug: 'data-analyst', kind: 'TRENDING', tags: ['spreadsheets', 'data analysis', 'dashboards'],
    ka: { title: 'მონაცემთა ანალიტიკოსი', shortSummary: 'ციფრებში პოულობს პასუხს, რას აკეთებს ბიზნესი სწორად და რას არა.',
      whatItMeans: 'ბიზნესი ყოველდღე აგროვებს ციფრებს: გაყიდვებს, ვიზიტორებს, ხარჯებს. ანალიტიკოსი ამ ციფრებს გასაგებ დასკვნად აქცევს.',
      whatTheyDo: 'აგროვებს და ასუფთავებს მონაცემებს ცხრილებში, ეძებს კანონზომიერებას („ორშაბათს გაყიდვები ეცემა, რატომ?“) და ამზადებს მარტივ დიაგრამებს მენეჯერისთვის. შედეგს ისე უხსნის, რომ ციფრებში ჩაუხედავმაც გაიგოს.' },
    en: { title: 'Data analyst', shortSummary: 'Finds answers in numbers about what a business does well and what it does not.',
      whatItMeans: 'Every business collects numbers every day: sales, visitors, costs. An analyst turns those numbers into a clear conclusion.',
      whatTheyDo: 'They gather and clean data in spreadsheets, look for patterns ("sales drop on Mondays, why?") and prepare simple charts for a manager. They explain the result so that someone who does not read numbers can still follow.' },
  },
  {
    slug: 'ai-agent-builder', kind: 'FUTURE', tags: ['ai agents', 'prompting', 'workflow tools'],
    ka: { title: 'AI აგენტების შემქმნელი', shortSummary: 'ქმნის AI „თანამშრომლებს“, რომლებიც დავალებას თავად ასრულებენ.',
      whatItMeans: 'AI აგენტი არის პროგრამა, რომელსაც მხოლოდ კითხვაზე პასუხი კი არა, მთელი დავალების შესრულებაც შეუძლია: მაგალითად, მომხმარებელს მიწერს, ჯავშანს ამოწმებს და შეხვედრას ნიშნავს.',
      whatTheyDo: 'განსაზღვრავს, რა უნდა გააკეთოს აგენტმა და რა არ უნდა, ურთავს საჭირო ინსტრუმენტებს, წერს მკაფიო ინსტრუქციებს და ამოწმებს ბევრ მაგალითზე. ადევნებს თვალს მის მუშაობას და ასწორებს, როცა ის ცდება.' },
    en: { title: 'AI agent builder', shortSummary: 'Creates AI "co-workers" that carry out a task on their own.',
      whatItMeans: 'An AI agent is a program that does not only answer a question but can complete a whole task: for example write to a customer, check a booking and set up a meeting.',
      whatTheyDo: 'They decide what the agent should and should not do, connect the tools it needs, write clear instructions and test it on many examples. They watch how it works and fix it when it makes mistakes.' },
  },
  {
    slug: 'ai-video-producer', kind: 'FUTURE', tags: ['ai video', 'storytelling', 'video editing'],
    ka: { title: 'AI ვიდეოს პროდიუსერი', shortSummary: 'ქმნის ვიდეოებსა და რეკლამებს AI-ის ინსტრუმენტებით, დიდი სტუდიის გარეშე.',
      whatItMeans: 'ადრე ვიდეოსთვის კამერა, მსახიობები და მონტაჟის გუნდი იყო საჭირო. ახლა AI-ით ერთი ადამიანიც შეძლებს ისტორიის გახმოვანებას, გამოსახულებებისა და მოძრაობის შექმნას.',
      whatTheyDo: 'წერს მოკლე სცენარს, ქმნის კადრებს AI-ის ინსტრუმენტებით, ამატებს ხმას და მუსიკას და აწყობს ვიდეოს. შედეგს ამოწმებს, რომ ისტორია გასაგები იყოს და ხარისხი კარგი.' },
    en: { title: 'AI video producer', shortSummary: 'Makes videos and ads with AI tools, without a big studio.',
      whatItMeans: 'Video used to need a camera, actors and an editing team. With AI one person can now tell a story, create the images and the motion.',
      whatTheyDo: 'They write a short script, create scenes with AI tools, add voice and music and assemble the video. Then they check that the story is clear and the quality is good.' },
  },
  {
    slug: 'cybersecurity-analyst', kind: 'FUTURE', tags: ['cybersecurity basics', 'risk assessment', 'networks'],
    ka: { title: 'კიბერუსაფრთხოების ანალიტიკოსი', shortSummary: 'იცავს კომპანიის სისტემებსა და მონაცემებს თაღლითებისა და ჰაკერებისგან.',
      whatItMeans: 'რაც მეტი საქმე ინტერნეტშია, მით მეტი მოტყუებისა და გატეხვის მცდელობაა. ეს სპეციალისტი ზრუნავს, რომ კომპანიის ანგარიშებსა და მონაცემებს უცხო ვერ მიწვდეს.',
      whatTheyDo: 'ამოწმებს, სად არის სისტემა სუსტი, აწესებს წესებს (პაროლები, წვდომები), ამჩნევს საეჭვო მოქმედებას და მოვლენის შემდეგ ხსნის, რა მოხდა. თანამშრომლებსაც ასწავლის, როგორ ამოიცნონ თაღლითური წერილი.' },
    en: { title: 'Cybersecurity analyst', shortSummary: 'Protects a company\'s systems and data from scammers and hackers.',
      whatItMeans: 'The more work moves online, the more attempts there are to trick or break in. This specialist makes sure strangers cannot reach a company\'s accounts and data.',
      whatTheyDo: 'They check where a system is weak, set rules (passwords, access), notice suspicious activity and work out what happened after an incident. They also teach colleagues how to spot a scam email.' },
  },
  {
    slug: 'no-code-app-builder', kind: 'FUTURE', tags: ['no-code tools', 'app design', 'ai assistants'],
    ka: { title: 'No-code აპლიკაციების შემქმნელი', shortSummary: 'აკეთებს აპებსა და სისტემებს კოდის წერის გარეშე, AI-ისა და ვიზუალური ინსტრუმენტებით.',
      whatItMeans: 'No-code ნიშნავს „კოდის გარეშე“: აპლიკაციას აწყობ ბლოკებისგან, როგორც კონსტრუქტორს, და AI-ს ეხმარება დანარჩენში.',
      whatTheyDo: 'ესაუბრება კლიენტს, ხვდება, რა უნდა ჰქონდეს მის აპს (მაგალითად, ჯავშნის ფორმა ან მარაგის აღრიცხვა), აწყობს მას ვიზუალურ პლატფორმაზე და ამოწმებს მუშაობას. სწრაფად ცვლის, როცა კლიენტს სურვილი ეცვლება.' },
    en: { title: 'No-code app builder', shortSummary: 'Builds apps and systems without writing code, using AI and visual tools.',
      whatItMeans: 'No-code means "without code": you put an app together from blocks, like a construction set, and AI helps with the rest.',
      whatTheyDo: 'They talk to a client, work out what the app needs (for example a booking form or stock tracking), build it on a visual platform and test it. They change it quickly when the client\'s needs change.' },
  },
  {
    slug: 'ai-trainer-for-teams', kind: 'FUTURE', tags: ['ai literacy', 'teaching', 'prompting'],
    ka: { title: 'AI ტრენერი გუნდებისთვის', shortSummary: 'კომპანიის თანამშრომლებს ასწავლის, როგორ გამოიყენონ AI ყოველდღიურ საქმეში.',
      whatItMeans: 'ბევრ კომპანიას AI უკვე აქვს, მაგრამ თანამშრომლებმა არ იციან, როგორ გამოიყენონ. ტრენერი ამ ხარვეზს ავსებს.',
      whatTheyDo: 'სწავლობს, რა საქმეს აკეთებს გუნდი, ირჩევს AI-ის შესაფერის ინსტრუმენტებს და ატარებს მოკლე პრაქტიკულ ვორკშოპებს. აჩვენებს უსაფრთხო წესებს, მაგალითად რა მონაცემი არ უნდა ჩაიწეროს AI-ში.' },
    en: { title: 'AI trainer for teams', shortSummary: 'Teaches a company\'s staff how to use AI in their daily work.',
      whatItMeans: 'Many companies already have AI, but their people do not know how to use it. The trainer closes that gap.',
      whatTheyDo: 'They learn what a team does, choose the AI tools that fit and run short practical workshops. They also show safe habits, such as what data must never be pasted into an AI tool.' },
  },
];

/** The built-in list in one language (Georgian site -> ka, every other language -> English), in the same shape the API list has. */
export function seedProfessions(lang: Lang): MarketProfession[] {
  return SEEDS.map((s) => ({ slug: s.slug, kind: s.kind, syllabusSeedTags: s.tags, ...s[lang] }));
}
