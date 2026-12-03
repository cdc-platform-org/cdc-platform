/**
 * Idempotent setup of the AI-led course "Business English for Startups: Pitching & Investor Q&A".
 *
 *   npx ts-node --transpile-only scripts/seedStartupEnglishCourse.ts                       # dry run (prints the plan, changes nothing)
 *   npx ts-node --transpile-only scripts/seedStartupEnglishCourse.ts --apply --teacher-email admin@example.com
 *
 * Options: --course-id <uuid> (default: the course whose title mentions "Pitching"), --apply,
 * --teacher-email <email> (owner of the MentorCourse; must be an admin account), --overwrite-description
 * (also replaces Course.description / descriptionEn; by default only the 9-language descriptionByLocale
 * of the agent config is written, and existing course text is left alone).
 *
 * Safe to re-run: the course must already exist (it is never created or deleted), existing modules/lessons
 * and sources are never duplicated, student data is never touched.
 */
import crypto from 'crypto';
import { PrismaClient, Prisma } from '@prisma/client';
import { findForbiddenCopy } from '../src/config/courseCopyStandards';

const prisma = new PrismaClient();
const LOCALES = ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'] as const;

// Course description per site language: AI teacher, weekly refresh, learn in any language.
export const DESCRIPTIONS: Record<(typeof LOCALES)[number], string> = {
  ka: `## ბიზნეს ინგლისური სტარტაპერებისთვის: Pitching & Q&A ინვესტორებთან

ისწავლეთ, როგორ წარადგინოთ სტარტაპი ინგლისურად: Hook, პრობლემა და გადაწყვეტა, TAM/SAM/SOM, ტრაქშენი და ბიზნეს მოდელი, The Ask და ინვესტორის Q&A სიმულაცია.

- **კურსს თავიდან ბოლომდე უძღვება AI მასწავლებელი აგენტი:** ხსნის ტერმინებსა და ფრაზებს, გაძლევთ სავარჯიშოებს, უსწორებს თქვენს პიჩს, აფასებს პასუხებს და ინახავს პროგრესს.
- **ცოდნა ყოველ 7 დღეში ერთხელ ავტომატურად ახლდება:** თანამედროვე მეთოდები, ინსტრუმენტები, ბაზრის კონტექსტი და რეალური მაგალითები.
- **სწავლა შეგიძლიათ საიტის ნებისმიერ ენაზე:** AI მასწავლებელი გიხსნით თქვენს ენაზე, ხოლო პიჩს ინგლისურად ივარჯიშებთ.`,
  en: `## Business English for Startups: Pitching & Investor Q&A

Learn to present your startup in English: the Hook, Problem/Solution, TAM/SAM/SOM, Traction and Business Model, The Ask and an Investor Q&A simulation.

- **An AI teacher agent leads the course from start to finish:** it explains terms and phrases, gives exercises, corrects your pitch, grades your answers and keeps your progress.
- **Its knowledge refreshes automatically every 7 days:** modern methods, tools, market context and real examples.
- **Learn in any language of this site:** the AI teacher explains in your language while you practise your pitch in English.`,
  de: `## Business-Englisch für Startups: Pitching & Investoren-Q&A

Lerne, dein Startup auf Englisch zu präsentieren: Hook, Problem/Lösung, TAM/SAM/SOM, Traction und Geschäftsmodell, The Ask und eine Investoren-Q&A-Simulation.

- **Eine KI-Lehrkraft führt dich vom Anfang bis zum Ende durch den Kurs:** sie erklärt Begriffe und Formulierungen, gibt Übungen, verbessert deinen Pitch, bewertet deine Antworten und speichert deinen Fortschritt.
- **Ihr Wissen wird automatisch alle 7 Tage aktualisiert:** moderne Methoden, Tools, Marktkontext und reale Beispiele.
- **Lernen in jeder Sprache dieser Website:** Die KI-Lehrkraft erklärt in deiner Sprache, während du deinen Pitch auf Englisch übst.`,
  es: `## Inglés de negocios para startups: Pitching y preguntas de inversores

Aprende a presentar tu startup en inglés: el Hook, Problema/Solución, TAM/SAM/SOM, tracción y modelo de negocio, The Ask y una simulación de preguntas de inversores.

- **Un agente profesor de IA dirige el curso de principio a fin:** explica términos y frases, propone ejercicios, corrige tu pitch, califica tus respuestas y guarda tu progreso.
- **Su conocimiento se actualiza automáticamente cada 7 días:** métodos modernos, herramientas, contexto de mercado y ejemplos reales.
- **Aprende en cualquier idioma de este sitio:** el profesor de IA explica en tu idioma y tú practicas tu pitch en inglés.`,
  fr: `## Anglais des affaires pour startups : Pitching et Q&R avec les investisseurs

Apprenez à présenter votre startup en anglais : le Hook, Problème/Solution, TAM/SAM/SOM, traction et modèle économique, The Ask et une simulation de questions d'investisseurs.

- **Un agent professeur IA dirige le cours du début à la fin :** il explique les termes et les expressions, propose des exercices, corrige votre pitch, note vos réponses et conserve votre progression.
- **Ses connaissances sont mises à jour automatiquement tous les 7 jours :** méthodes modernes, outils, contexte de marché et exemples réels.
- **Apprenez dans n'importe quelle langue de ce site :** le professeur IA explique dans votre langue pendant que vous pratiquez votre pitch en anglais.`,
  uk: `## Бізнес-англійська для стартаперів: Pitching і Q&A з інвесторами

Навчіться презентувати стартап англійською: Hook, проблема та рішення, TAM/SAM/SOM, traction і бізнес-модель, The Ask та симуляція запитань інвестора.

- **Курс від початку до кінця веде AI-викладач:** він пояснює терміни й фрази, дає вправи, виправляє ваш пітч, оцінює відповіді та зберігає прогрес.
- **Його знання автоматично оновлюються раз на 7 днів:** сучасні методи, інструменти, ринковий контекст і реальні приклади.
- **Навчайтеся будь-якою мовою цього сайту:** AI-викладач пояснює вашою мовою, а пітч ви тренуєте англійською.`,
  tr: `## Girişimciler için İş İngilizcesi: Pitching ve Yatırımcı Soru-Cevap

Girişiminizi İngilizce sunmayı öğrenin: Hook, Problem/Çözüm, TAM/SAM/SOM, traction ve iş modeli, The Ask ve yatırımcı soru-cevap simülasyonu.

- **Kursu baştan sona bir yapay zekâ öğretmen ajanı yönetir:** terimleri ve ifadeleri açıklar, alıştırmalar verir, pitch'inizi düzeltir, cevaplarınızı değerlendirir ve ilerlemenizi kaydeder.
- **Bilgisi her 7 günde bir otomatik olarak güncellenir:** modern yöntemler, araçlar, pazar bağlamı ve gerçek örnekler.
- **Bu sitedeki her dilde öğrenin:** yapay zekâ öğretmeni kendi dilinizde anlatır, pitch'inizi ise İngilizce çalışırsınız.`,
  hy: `## Գործնական անգլերեն ստարտափերի համար. Pitching և Q&A ներդրողների հետ

Սովորեք ներկայացնել ձեր ստարտափը անգլերեն. Hook, խնդիր և լուծում, TAM/SAM/SOM, traction և բիզնես մոդել, The Ask և ներդրողի Q&A սիմուլյացիա։

- **Դասընթացը սկզբից մինչև վերջ վարում է AI ուսուցիչ-գործակալը.** նա բացատրում է տերմինները և արտահայտությունները, տալիս է վարժություններ, ուղղում է ձեր փիչը, գնահատում է պատասխանները և պահպանում է առաջընթացը։
- **Նրա գիտելիքը ավտոմատ թարմացվում է յուրաքանչյուր 7 օրը մեկ.** ժամանակակից մեթոդներ, գործիքներ, շուկայական համատեքստ և իրական օրինակներ։
- **Սովորեք այս կայքի ցանկացած լեզվով.** AI ուսուցիչը բացատրում է ձեր լեզվով, իսկ փիչը վարժեցնում եք անգլերեն։`,
  az: `## Startaperlər üçün biznes ingiliscəsi: Pitching və investorlarla Q&A

Startapınızı ingiliscə təqdim etməyi öyrənin: Hook, problem və həll, TAM/SAM/SOM, traction və biznes modeli, The Ask və investor Q&A simulyasiyası.

- **Kursu əvvəldən sona qədər süni intellekt müəllim agenti aparır:** terminləri və ifadələri izah edir, tapşırıqlar verir, pitch-inizi düzəldir, cavablarınızı qiymətləndirir və irəliləyişinizi saxlayır.
- **Biliyi hər 7 gündən bir avtomatik yenilənir:** müasir metodlar, alətlər, bazar konteksti və real nümunələr.
- **Bu saytın istənilən dilində öyrənin:** süni intellekt müəllimi sizin dilinizdə izah edir, pitch-i isə ingiliscə məşq edirsiniz.`,
};

type Practice = { type: string; description: string; difficulty: 'easy' | 'medium' | 'hard' };
interface LessonSeed { title: string; summary: string; objectives: string[]; topics: string[]; example: string; practice: Practice[]; homework: [string, string]; kind?: 'LEARN' | 'PRACTICE' | 'PROJECT' | 'ASSESSMENT' }

const flow = [{ step: 'Warm-up and key phrases', minutes: 5 }, { step: 'Explanation with a real example', minutes: 10 }, { step: 'Guided practice', minutes: 10 }, { step: 'Check and feedback', minutes: 5 }];
const mk = (title: string, summary: string, objectives: string[], topics: string[], example: string, practice: Practice[], homework: [string, string], kind: LessonSeed['kind'] = 'LEARN'): LessonSeed => ({ title, summary, objectives, topics, example, practice, homework, kind });

const MODULES: Array<{ title: string; summary: string; lessons: LessonSeed[] }> = [
  { title: 'Module 1: The Hook & the Problem', summary: 'Open a pitch in the first 15 seconds and describe a real problem clearly.', lessons: [
    mk('Hook: the first 15 seconds', 'Strong openings: a fact, a story or a question.', ['Write three hook variants', 'Choose and justify the best one'], ['hook types', 'storytelling', 'opening phrases'], 'A founder opens with one striking customer story instead of "Hello, my name is".', [{ type: 'SHORT_ANSWER', description: 'Rewrite a weak opening into a strong hook.', difficulty: 'easy' }, { type: 'PRACTICAL', description: 'Record yourself saying your hook and note what to cut.', difficulty: 'medium' }], ['Write your own 3 hooks in English.', 'A text with three hook variants.']),
    mk('Problem & Solution', 'Describe who suffers, how much, and how your solution fits.', ['Define the customer and the problem', 'Explain the solution in plain English'], ['problem statement', 'customer pain', 'solution fit'], 'A pitch that names one specific customer and one painful, frequent problem.', [{ type: 'ESSAY', description: 'Write the problem and solution of your startup in 6 sentences.', difficulty: 'medium' }, { type: 'QUIZ', description: 'Choose the clearest problem statement.', difficulty: 'easy' }], ['Write the Problem/Solution part of your pitch.', 'A text of 80-120 words.']),
  ] },
  { title: 'Module 2: TAM, SAM, SOM', summary: 'Size the market honestly and explain the logic in English.', lessons: [
    mk('TAM / SAM / SOM explained', 'The three market layers and how they nest.', ['Explain the three terms', 'Place a startup in the right layers'], ['TAM', 'SAM', 'SOM', 'top-down vs bottom-up'], 'A startup that sizes its market bottom-up from real customer counts.', [{ type: 'MATCHING', description: 'Match TAM, SAM and SOM to their definitions.', difficulty: 'easy' }, { type: 'CALCULATION', description: 'Build a simple bottom-up SOM estimate.', difficulty: 'medium' }], ['Estimate TAM, SAM and SOM for your startup.', 'Three figures with the reasoning (assumptions stated).']),
    mk('Talking about the market', 'Phrases for presenting market size credibly.', ['Present the market in 30 seconds', 'State assumptions honestly'], ['market phrases', 'assumptions', 'sources'], 'A founder who says what is assumed and where the numbers come from.', [{ type: 'SHORT_ANSWER', description: 'Say your market slide in 4 sentences.', difficulty: 'medium' }], ['Write the Market part of your pitch.', 'A text of 60-100 words.']),
  ] },
  { title: 'Module 3: Traction & Business Model', summary: 'Show proof and explain how the startup makes money.', lessons: [
    mk('Traction that investors believe', 'Real proof: users, revenue, pilots, waitlist; avoiding vanity metrics.', ['Choose the right traction metrics', 'Present traction honestly'], ['traction', 'metrics', 'vanity metrics'], 'A pre-revenue startup that shows a waitlist and three paid pilots.', [{ type: 'CASE_STUDY', description: 'Decide which metrics to show for an early-stage startup.', difficulty: 'medium' }], ['Write the Traction part of your pitch.', 'A text of 60-100 words.']),
    mk('Business model in one minute', 'Revenue streams, pricing and unit logic in simple English.', ['Explain how the startup earns money', 'Give one unit-economics example'], ['revenue model', 'pricing', 'unit economics'], 'A subscription startup that explains price, cost and payback in three sentences.', [{ type: 'ESSAY', description: 'Explain your business model in 5 sentences.', difficulty: 'medium' }], ['Write the Business Model part of your pitch.', 'A text of 60-100 words.']),
  ] },
  { title: 'Module 4: The Ask', summary: 'Say what you raise, for what, and what it achieves.', lessons: [
    mk('The Ask: amount, use, milestones', 'A clear ask that matches the stage.', ['State amount, use of funds and milestones', 'End with a clear next step'], ['the ask', 'use of funds', 'milestones'], 'An ask that links the amount to three measurable milestones.', [{ type: 'SHORT_ANSWER', description: 'Rewrite a vague ask into a precise one.', difficulty: 'medium' }], ['Write The Ask for your startup.', 'A text of 50-90 words, without figures you cannot support.']),
    mk('Full pitch assembly', 'Put all parts into one confident 2-minute pitch.', ['Assemble the full pitch', 'Keep a natural spoken style'], ['structure', 'transitions', 'timing'], 'A pitch where each part leads into the next with one linking sentence.', [{ type: 'PROJECT', description: 'Assemble and refine your full pitch.', difficulty: 'hard' }], ['Write your full pitch.', 'A 2-minute pitch text.']),
  ] },
  { title: 'Module 5: Investor Q&A Simulation', summary: 'Answer tough questions calmly in English.', lessons: [
    mk('Common investor questions', 'The questions every founder gets and how to structure answers.', ['Recognise the 8 classic questions', 'Structure a short, direct answer'], ['classic questions', 'answer structure', 'bridging phrases'], 'A founder answers a competition question honestly and moves to the strengths.', [{ type: 'SHORT_ANSWER', description: 'Answer "Why now?" and "Who are your competitors?".', difficulty: 'medium' }], ['Prepare answers to 3 investor questions.', 'Three answers of 40-70 words each.']),
    mk('Live Q&A practice', 'A full simulation with an investor persona.', ['Handle follow-up questions', 'Stay concise under pressure'], ['follow-ups', 'tough questions', 'composure'], 'A founder who admits a gap and explains how it will be closed.', [{ type: 'PRACTICAL', description: 'Run a Q&A simulation in the Investor Q&A tab and review the report.', difficulty: 'hard' }], ['Complete one Q&A simulation and note 3 improvements.', 'A short reflection text.']),
  ] },
  { title: 'Module 6: Modern pitching methods & tools', summary: 'Current methods, decks and tools (refreshed weekly by the AI teacher).', lessons: [
    mk('Modern pitch methods', 'Current storytelling frameworks and deck practices.', ['Compare two pitch frameworks', 'Choose one for your startup'], ['storytelling frameworks', 'deck structure', 'demo day pitches'], 'Real cases from the weekly knowledge update.', [{ type: 'CASE_STUDY', description: 'Analyse a recent real pitch from the knowledge base.', difficulty: 'medium' }], ['Choose a framework and justify it.', 'A text of 80-120 words.']),
    mk('Tools for pitching', 'Tools for decks, data rooms and investor updates (updated weekly).', ['Pick tools that fit your stage', 'Prepare a simple investor update'], ['deck tools', 'data room', 'investor updates'], 'Tools listed in the weekly knowledge update.', [{ type: 'PROJECT', description: 'Draft a one-page investor update.', difficulty: 'medium' }], ['Write a one-page investor update.', 'A text of 120-200 words.']),
  ] },
];

const SOURCES = [
  { url: 'https://techcrunch.com/category/startups/feed/', label: 'TechCrunch Startups (RSS)', kind: 'RSS' },
  { url: 'https://www.ycombinator.com/blog', label: 'Y Combinator Blog', kind: 'PAGE' },
];

const TOPIC = 'Business English for startup founders: pitching to investors (Hook, Problem/Solution, TAM/SAM/SOM, Traction and Business Model, The Ask), investor Q&A, modern pitch methods, tools and recent real cases.';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

async function main() {
  const apply = flag('apply');
  const log = (m: string) => console.log(`${apply ? '[apply]' : '[dry-run]'} ${m}`);

  // Copy standard: "free lessons for N days", never a "free N-day trial".
  for (const l of LOCALES) {
    const bad = findForbiddenCopy(DESCRIPTIONS[l], l);
    if (bad.length) throw new Error(`Description (${l}) uses a forbidden phrase: ${bad[0]}`);
  }

  const courseId = arg('course-id');
  const course = courseId
    ? await prisma.course.findUnique({ where: { id: courseId } })
    : await prisma.course.findFirst({ where: { OR: [{ title: { contains: 'Pitching', mode: 'insensitive' } }, { titleEn: { contains: 'Pitching', mode: 'insensitive' } }] } });
  if (!course) throw new Error('Course not found. Pass --course-id <uuid>. (The script never creates the course.)');
  log(`course: ${course.title} (${course.id})`);

  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId: course.id } });
  let mentorCourseId = config?.mentorCourseId ?? null;

  // 1) Course fields: teaching languages (all 9), no studio tabs.
  log(`course fields: teachingLanguages=${LOCALES.join(',')}, language=BOTH, learnTools=[]`);
  if (flag('overwrite-description')) log('course description (ka/en) will be overwritten');
  if (apply) {
    await prisma.course.update({
      where: { id: course.id },
      data: {
        teachingLanguages: [...LOCALES],
        language: 'BOTH',
        learnTools: [],
        ...(flag('overwrite-description') ? { description: DESCRIPTIONS.ka, descriptionEn: DESCRIPTIONS.en } : {}),
      },
    });
  }

  // 2) MentorCourse with the 7-module structure (only when none is linked yet).
  if (!mentorCourseId) {
    const email = arg('teacher-email');
    if (!email) {
      log('MentorCourse: skipped (pass --teacher-email <admin email> to create it)');
    } else {
      const teacher = await prisma.user.findUnique({ where: { email }, select: { id: true, adminRole: true } });
      if (!teacher?.adminRole) throw new Error('--teacher-email must be an existing admin account.');
      log(`MentorCourse: create with ${MODULES.length} modules / ${MODULES.reduce((n, m) => n + m.lessons.length, 0)} lessons, owner ${email}`);
      if (apply) {
        const start = new Date('2026-01-01T00:00:00Z'); // past on purpose: self-paced, every lesson is open
        const end = new Date('2036-01-01T00:00:00Z');
        const mc = await prisma.mentorCourse.create({
          data: {
            teacherId: teacher.id,
            title: course.titleEn || course.title,
            audience: 'Startup founders and professionals who must pitch to international investors in English.',
            goals: 'Deliver a clear, confident English investor pitch and handle investor Q&A.',
            instructions: 'Practice language is English; explain in the learner\'s language. Use only facts from the weekly knowledge block for market cases.',
            teachingLocale: 'ka',
            startDate: start,
            endDate: end,
            weekdays: [1, 2, 3, 4, 5, 6, 7],
            minutesPerLesson: 30,
            taskTypes: ['QUIZ', 'SHORT_ANSWER', 'ESSAY', 'CASE_STUDY', 'MATCHING', 'PRACTICAL', 'CALCULATION', 'PROJECT'],
            excludedDates: [],
            status: 'ACTIVE',
            joinCode: crypto.randomBytes(5).toString('hex').toUpperCase(),
          },
        });
        mentorCourseId = mc.id;
        let position = 0;
        for (const [mi, m] of MODULES.entries()) {
          const mod = await prisma.mentorModule.create({ data: { courseId: mc.id, position: mi + 1, title: m.title, summary: m.summary, weight: 1 } });
          for (const l of m.lessons) {
            position += 1;
            const date = new Date(start.getTime() + position * 86_400_000);
            await prisma.mentorLesson.create({
              data: {
                courseId: mc.id, moduleId: mod.id, position, date, kind: l.kind ?? 'LEARN', title: l.title, objectives: l.objectives, topics: l.topics,
                plan: { summary: l.summary, flow, realWorldExample: l.example, practiceIdeas: l.practice, homework: { description: l.homework[0], deliverable: l.homework[1] }, sourceHeadings: [] } as unknown as Prisma.InputJsonValue,
                sourceChunkIds: [],
              },
            });
          }
        }
      }
    }
  } else {
    log(`MentorCourse already linked (${mentorCourseId}); structure left untouched`);
  }

  // 3) Agent config: 9-language descriptions, topic, weekly refresh (drafts only until an admin turns on autoPublish).
  log('agent config: upsert (descriptionByLocale for 9 languages, 7-day refresh, autoPublish OFF)');
  if (apply) {
    await prisma.courseAgentConfig.upsert({
      where: { courseId: course.id },
      create: { courseId: course.id, mentorCourseId, topic: TOPIC, targetLanguage: 'en', descriptionByLocale: DESCRIPTIONS as unknown as Prisma.InputJsonValue, nextKnowledgeUpdateAt: new Date() },
      update: { descriptionByLocale: DESCRIPTIONS as unknown as Prisma.InputJsonValue, ...(mentorCourseId ? { mentorCourseId } : {}) },
    });
    // 4) Curated knowledge sources (only when the course has none).
    if ((await prisma.courseKnowledgeSource.count({ where: { courseId: course.id } })) === 0) {
      await prisma.courseKnowledgeSource.createMany({ data: SOURCES.map((s) => ({ courseId: course.id, ...s })) });
    }
  }
  log('done');
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
