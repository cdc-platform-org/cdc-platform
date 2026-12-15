/**
 * Knowledge base - the platform's own VERIFIED starter material for "Startup English": the spoken business English a founder needs
 * (elevator pitch and storytelling, investor Q&A and startup metrics, cold outreach and networking, product demo and negotiation).
 * The ready-made course agent (/admin/course-agent/new) builds a course from the folder `startup-english`, and the AI English mentor's
 * voice practice (services/englishVoice) drills its "Key phrases" and plays its roles (investor, client, partner, contact).
 * Written by the CDC team, in Georgian with the English phrases a learner says out loud; sources are general references (sourceUrl).
 * Each document is one chunk; knowledgeIndex.ts chunks published rows that have no chunk rows.
 * Written to the database ONCE by the data migration 20261209150000_startup_english_knowledge (generated from this file; the test
 * startupEnglishSeed.test.ts keeps the two identical). It also creates the folder, under business-office. An admin may edit, move or
 * trash the documents afterwards like any other.
 */
import type { SeedDocument } from './webProgrammingSeed';

export const STARTUP_ENGLISH_FOLDER = {
  id: '5d1f3a0e-6b6a-4c53-9a47-0a1b2c3d4e21',
  slug: 'startup-english',
  nameKa: 'Startup English (სტარტაპ ინგლისური)',
  nameEn: 'Startup English',
  parentSlug: 'business-office',
  description: 'ბიზნეს ინგლისური დამფუძნებლისთვის: Elevator Pitch, ინვესტორის კითხვები და მეტრიკები, Cold Outreach, პროდუქტის დემო და მოლაპარაკება.',
  sortOrder: 45,
};

export const STARTUP_ENGLISH_DOCUMENTS: SeedDocument[] = [
  {
    sourceFilename: 'startup-english/01-elevator-pitch-storytelling.md',
    title: 'Startup English: Elevator Pitch და Storytelling',
    sourceUrl: 'https://www.ycombinator.com/library',
    sourceDomain: 'www.ycombinator.com',
    content: `# Elevator Pitch და Storytelling (სტარტაპის მოკლე წარდგენა)

Elevator pitch არის 30-60 წამიანი წარდგენა: ვინ ხარ, რა პრობლემას აგვარებ, ვისთვის და რატომ ახლა. მიზანი არ არის ყველაფრის თქმა - მიზანია, მსმენელმა შემდეგი კითხვა დაგისვას.

## სტრუქტურა (5 ნაბიჯი)
1. Hook - ერთი წინადადება, რომელიც ყურადღებას იპყრობს (ციფრი ან ისტორია).
2. Problem - ვის აქვს პრობლემა და რა უჯდება მას.
3. Solution - რას აკეთებს შენი პროდუქტი, მარტივი სიტყვებით.
4. Traction - რა გაქვს უკვე: მომხმარებლები, შემოსავალი, ზრდა.
5. Ask - რა გინდა მსმენელისგან: შეხვედრა, ინვესტიცია, ინტროდუქცია.

## Storytelling: ისტორია ციფრებამდე
- დაიწყე კონკრეტული ადამიანით: "Last year, a bakery owner in Tbilisi lost ten hours a week on paperwork."
- აჩვენე ცვლილება: before -> after. ჯერ ტკივილი, მერე შედეგი.
- ერთი ისტორია, ერთი მთავარი აზრი; ჟარგონი და გრძელი სიები ზედმეტია.
- დაასრულე მკაფიო თხოვნით (call to action).

## Key phrases (წარმოთქმის ვარჯიშისთვის)
- We help small businesses save ten hours a week on invoicing.
- Our customers are restaurant owners who still use paper.
- The problem is that most clinics lose patients after the first visit.
- We built a simple app that books appointments in one click.
- We launched three months ago and already have two hundred paying users.
- Our revenue grows twenty percent month over month.
- We are raising a seed round of five hundred thousand dollars.
- I would love to show you a quick demo next week.

## ხშირი შეცდომები
- "We are the Uber for X" ზედმეტად ზოგადია - თქვი, რას აკეთებ რეალურად.
- ზედმეტად სწრაფი ლაპარაკი: ჯობია ნაკლები სიტყვა და მკაფიო პაუზები.
- "We have no competitors" - ინვესტორი ამას არ იჯერებს; თქვი, რით განსხვავდები.

## პრაქტიკა
ჩაიწერე საკუთარი pitch 5 ნაბიჯით (მაქს. 90 სიტყვა), წაიკითხე ხმამაღლა 45 წამში და ივარჯიშე AI მენტორთან ინვესტორის როლურ საუბარში.

English terms: elevator pitch, hook, pain point, value proposition, traction, call to action, storytelling, before and after.`,
  },
  {
    sourceFilename: 'startup-english/02-investor-qa-metrics.md',
    title: 'Startup English: ინვესტორის კითხვები და მეტრიკები (MRR, ARR, CAC, LTV, Equity, Runway)',
    sourceUrl: 'https://a16z.com/16-startup-metrics/',
    sourceDomain: 'a16z.com',
    content: `# ინვესტორის კითხვები (Investor Q&A) და სტარტაპის მეტრიკები

ინვესტორთან საუბარში პასუხი უნდა იყოს მოკლე, ციფრით და გულწრფელი. თუ ციფრი არ იცი, თქვი: "I don't have that number with me, I will send it to you today."

## მთავარი მეტრიკები
- MRR (Monthly Recurring Revenue) - ყოველთვიური განმეორებადი შემოსავალი გამოწერებიდან. "Our MRR is twelve thousand dollars."
- ARR (Annual Recurring Revenue) - წლიური განმეორებადი შემოსავალი; ჩვეულებრივ ARR = MRR x 12.
- CAC (Customer Acquisition Cost) - ერთი ახალი მომხმარებლის მოზიდვის საშუალო ხარჯი: მარკეტინგისა და გაყიდვების ხარჯი / ახალი მომხმარებლების რაოდენობა.
- LTV (Lifetime Value) - რამდენ შემოსავალს მოიტანს ერთი მომხმარებელი მთელი პერიოდის განმავლობაში. ჯანსაღი ბიზნესისთვის ხშირად ითვლება LTV / CAC = 3 ან მეტი.
- Churn - მომხმარებლების წილი, ვინც თვის განმავლობაში წავიდა.
- Burn rate - რამდენ ფულს ხარჯავს კომპანია თვეში.
- Runway - რამდენი თვე ეყოფა კომპანიას არსებული ფული: ფული ანგარიშზე / burn rate. "We have eighteen months of runway."
- Equity - კომპანიის წილი. ინვესტორი ფულის სანაცვლოდ იღებს equity-ს; dilution არის დამფუძნებლის წილის შემცირება ახალი რაუნდის შემდეგ.
- Valuation - კომპანიის შეფასება: pre-money (ინვესტიციამდე) და post-money (ინვესტიციის შემდეგ).

## ტიპური კითხვები და პასუხის ფორმა
- "What is your traction?" -> "We have three hundred paying customers and our MRR grew from five to twelve thousand dollars in six months."
- "How do you acquire customers?" -> "Most customers come from partnerships with accountants; our CAC is forty dollars."
- "What is your LTV to CAC ratio?" -> "Our LTV is about four hundred dollars, so the ratio is around ten to one."
- "How much runway do you have?" -> "We have eleven months of runway at the current burn rate."
- "How much are you raising and what will you do with it?" -> "We are raising eight hundred thousand dollars to hire two engineers and grow sales in Armenia and Azerbaijan."
- "Who are your competitors?" -> "Big players focus on enterprises; we focus on small teams and we are three times cheaper."

## Key phrases (წარმოთქმის ვარჯიშისთვის)
- Our monthly recurring revenue is twelve thousand dollars.
- Our customer acquisition cost is forty dollars.
- The lifetime value of a customer is about four hundred dollars.
- We have eighteen months of runway.
- We are offering ten percent equity for this round.
- Churn dropped from eight to three percent last quarter.
- That is a great question, let me give you the exact number.

## პრაქტიკა
მოამზადე შენი სტარტაპის 6 ციფრი (MRR, ზრდა, CAC, LTV, churn, runway) და უპასუხე AI ინვესტორის კითხვებს ხმით, თითოეულს 20 წამში.

English terms: traction, recurring revenue, unit economics, burn rate, runway, dilution, pre-money valuation, post-money valuation, term sheet.`,
  },
  {
    sourceFilename: 'startup-english/03-cold-outreach-networking.md',
    title: 'Startup English: Cold Outreach და Networking',
    sourceUrl: 'https://www.ycombinator.com/library',
    sourceDomain: 'www.ycombinator.com',
    content: `# Cold Outreach და Networking (ახალი კონტაქტების დამყარება)

Cold outreach არის პირველი წერილი ან შეტყობინება ადამიანისთვის, ვინც ჯერ არ გიცნობს: ინვესტორი, პოტენციური კლიენტი, მენტორი ან პარტნიორი. Networking - ღონისძიებებზე და ონლაინ ურთიერთობების აწყობა.

## კარგი cold email-ის სტრუქტურა
1. Subject line - მოკლე და კონკრეტული: "Quick question about clinic scheduling".
2. Personal opening - რატომ წერ სწორედ მას: "I read your post about patient retention."
3. Who you are - ერთი წინადადება.
4. Value - რა სარგებელს მიიღებს ის.
5. Small ask - პატარა, ადვილად შესასრულებელი თხოვნა: 15 წუთიანი ზარი.
6. Easy close - "If now is not a good time, no problem at all."
- მთლიანი წერილი: 80-120 სიტყვა. ერთი თხოვნა, არა სამი.
- Follow-up: თუ პასუხი არ მოვიდა, 4-5 დღეში ერთი მოკლე შეხსენება.

## Networking ღონისძიებაზე
- გაცნობა: "Hi, I'm Nino, I'm building a booking app for clinics. What brings you here?"
- ჯერ კითხვები, მერე შენი ამბავი: ადამიანებს უყვართ, როცა უსმენენ.
- დასრულება: "It was great talking to you. Can I send you a short email this week?"
- იმავე დღეს გაუგზავნე მოკლე წერილი და შეახსენე, რაზე ისაუბრეთ.

## Key phrases (წარმოთქმის ვარჯიშისთვის)
- I came across your profile and loved your talk on fintech.
- I am the founder of a small startup that helps clinics book patients.
- Would you be open to a fifteen minute call next week?
- I would really value your feedback on our product.
- Thanks for your time, I know you are busy.
- Just following up on my email from last week.
- Could you introduce me to someone on your sales team?

## ხშირი შეცდომები
- ზედმეტად გრძელი წერილი და ბევრი დანართი.
- ზოგადი წერილი ყველასთვის ("Dear Sir or Madam").
- დიდი თხოვნა პირველივე წერილში ("Can you invest in us?").

## პრაქტიკა
დაწერე cold email ერთი ინვესტორისთვის 100 სიტყვაში, შემდეგ ივარჯიშე AI მენტორთან როლურ საუბარში, სადაც ის არის დაკავებული პროფესიონალი, რომელსაც პირველად ხვდები.

English terms: cold email, subject line, personalization, call to action, follow-up, warm introduction, networking, small talk.`,
  },
  {
    sourceFilename: 'startup-english/04-product-demo-negotiation.md',
    title: 'Startup English: პროდუქტის დემო და მოლაპარაკება',
    sourceUrl: 'https://www.ycombinator.com/library',
    sourceDomain: 'www.ycombinator.com',
    content: `# პროდუქტის დემო (Product Demo) და მოლაპარაკება (Negotiation)

## კარგი დემოს სტრუქტურა
1. Agenda - "In the next ten minutes I will show you three things."
2. კლიენტის პრობლემა - ჯერ ჰკითხე, მერე აჩვენე: "How do you handle this today?"
3. მხოლოდ ის ფუნქციები, რაც მის პრობლემას აგვარებს (არა ყველა ღილაკი).
4. შედეგი ციფრით - "This saves your team about five hours a week."
5. შემდეგი ნაბიჯი - "Shall we set up a two-week pilot?"

## წინააღმდეგობებზე პასუხი (Handling objections)
- "It's too expensive." -> "I understand. Let's look at the time it saves: five hours a week is more than the monthly price."
- "We already use another tool." -> "That makes sense. What do you like about it, and what is missing?"
- "We need to think about it." -> "Of course. What information would help you decide?"
- გაიმეორე კლიენტის აზრი შენი სიტყვებით (paraphrasing) - ეს აჩვენებს, რომ უსმენ.

## მოლაპარაკება (Negotiation)
- იცოდე შენი მინიმალური პირობა (walk-away point) და ალტერნატივა (BATNA - Best Alternative To a Negotiated Agreement).
- დათმობა მხოლოდ სანაცვლოდ: "We can offer a lower price if you sign for twelve months."
- ჰკითხე ინტერესებზე, არა მხოლოდ პოზიციაზე: "What matters most to you in this deal?"
- შეთანხმება ბოლოს ჩამოაყალიბე წერილობით: "Let me summarize what we agreed."

## Key phrases (წარმოთქმის ვარჯიშისთვის)
- Let me show you how it works in two minutes.
- How do you handle this process today?
- This feature saves your team about five hours a week.
- I understand your concern about the price.
- We can offer a discount if you sign an annual contract.
- What matters most to you in this partnership?
- Let me summarize what we agreed today.
- Shall we start with a two week pilot?

## პრაქტიკა
ჩაატარე 5-წუთიანი დემო AI კლიენტისთვის, უპასუხე ორ წინააღმდეგობას და დაასრულე შეთანხმებით შემდეგ ნაბიჯზე (pilot ან შემდეგი შეხვედრა).

English terms: product demo, agenda, pain point, objection handling, pilot, discount, annual contract, BATNA, walk-away point, concession, win-win.`,
  },
];

/** Fixed row ids, so the migration is the same text every time it is generated. */
const rowId = (index: number) => `8b3d0f21-5c2e-4a7b-9d4f-3a4b5c6d7e${String(index + 1).padStart(2, '0')}`;
const sql = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** The text of migration 20261209150000_startup_english_knowledge (data only, idempotent: an existing folder or document is left alone). */
export function renderStartupEnglishMigration(): string {
  const f = STARTUP_ENGLISH_FOLDER;
  const header = [
    '-- Startup English starter knowledge for Aia and the ready-made course agent (elevator pitch, investor Q&A and metrics, cold outreach,',
    '-- product demo and negotiation): DATA ONLY, no schema change. Generated from services/knowledgeBase/startupEnglishSeed.ts (the test keeps',
    '-- them identical). A new folder startup-english under business-office; documents VERIFIED (= PUBLISHED) and PUBLIC.',
    '-- Idempotent: a folder or document that already exists (also one an admin edited, moved or trashed) is left alone.',
    '',
  ];
  const folder = [
    'INSERT INTO "knowledge_folders" ("id", "slug", "nameKa", "nameEn", "parentId", "description", "sortOrder", "updatedAt")',
    `SELECT ${sql(f.id)}, ${sql(f.slug)}, ${sql(f.nameKa)}, ${sql(f.nameEn)}, (SELECT "id" FROM "knowledge_folders" WHERE "slug" = ${sql(f.parentSlug)}), ${sql(f.description)}, ${f.sortOrder}, CURRENT_TIMESTAMP`,
    `WHERE NOT EXISTS (SELECT 1 FROM "knowledge_folders" WHERE "slug" = ${sql(f.slug)});`,
    '',
  ].join('\n');
  const inserts = STARTUP_ENGLISH_DOCUMENTS.map((doc, index) => [
    'INSERT INTO "cdc_knowledge_documents" ("id", "sourceFilename", "chunkIndex", "totalChunks", "content", "updatedAt", "folderId", "status", "visibility", "resourceType", "createdBy", "title", "sourceUrl", "sourceDomain")',
    `SELECT ${sql(rowId(index))}, ${sql(doc.sourceFilename)}, 0, 1, ${sql(doc.content)}, CURRENT_TIMESTAMP, (SELECT "id" FROM "knowledge_folders" WHERE "slug" = ${sql(f.slug)}), 'PUBLISHED'::"KnowledgeDocStatus", 'PUBLIC'::"KnowledgeVisibility", 'TUTORIAL'::"KnowledgeResourceType", 'ADMIN'::"KnowledgeCreator", ${sql(doc.title)}, ${sql(doc.sourceUrl)}, ${sql(doc.sourceDomain)}`,
    `WHERE NOT EXISTS (SELECT 1 FROM "cdc_knowledge_documents" WHERE "sourceFilename" = ${sql(doc.sourceFilename)});`,
    '',
  ].join('\n'));
  return [...header, folder, ...inserts].join('\n');
}
