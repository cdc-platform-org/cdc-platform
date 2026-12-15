/** Modules 1-2: Hook and elevator pitch; Problem, solution and "why now?". Example companies and figures are illustrative. */
import type { CurriculumModule } from '../types';
import { anti, drill, quiz, roleplay } from './builders';

export const HOOK_MODULE: CurriculumModule = {
  slug: 'hook',
  titleKa: 'მოდული 1: Hook და Elevator Pitch',
  titleEn: 'Module 1: Hook & Elevator Pitch',
  summaryEn: 'Open with attention, position the company in one sentence and deliver a 30-second and a 60-second pitch.',
  lessons: [
    {
      slug: 'hook-30-seconds',
      titleKa: 'Hook და 30-წამიანი წარდგენა',
      titleEn: 'The hook and the 30-second pitch',
      goalKa: 'პირველივე წინადადებით მიიპყრო ყურადღება და 30 წამში თქვა, რას აკეთებ და ვისთვის.',
      goalEn: 'Catch attention with the first sentence and say in 30 seconds what you do and for whom.',
      outcomeKa: 'შენი one-liner და 30-წამიანი pitch ინგლისურად (60-75 სიტყვა).',
      outcomeEn: 'Your one-liner and a 30-second pitch in English (60-75 words).',
      phrases: [
        'We help small clinics fill empty appointment slots.',
        'Every week a typical clinic loses ten hours to phone calls.',
        'We are building booking software for private clinics.',
        'In one sentence, we turn missed calls into booked visits.',
        'Can I show you how it works in two minutes?',
      ],
      antiPatterns: [
        anti('Hello, my name is Nino and today I want to talk about our project.', 'Private clinics lose patients because nobody answers the phone. We fix that.', 'პირველი წამები პრობლემას დაუთმე, არა მისალმებას.', 'Spend the first seconds on the problem, not on the greeting.'),
        anti('We are a revolutionary AI-powered ecosystem for healthcare.', 'We are booking software that answers patients when the front desk cannot.', 'ბუნდოვანი სიდიდეები არაფერს ამბობს; თქვი, რა არის პროდუქტი.', 'Big adjectives say nothing; name what the product is.'),
        anti('We are the Uber for doctors.', 'Patients book a visit online in one minute, without calling.', '"X for Y" ხშირად აბნევს; აღწერე რეალური მოქმედება.', '"X for Y" often confuses; describe the real action.'),
      ],
      sources: ['yc-pitch-talk', 'yt-hale', 'wiki-elevator'],
      quiz: [
        quiz('Which opening is the strongest hook?', ['Hello everyone, thank you for having me.', 'Private clinics miss one call in four, and each missed call is a lost patient.', 'We use the latest technologies to disrupt healthcare.', 'Our team is very passionate.'], 1, 'კონკრეტული პრობლემა შედეგთან ერთად იჭერს ყურადღებას.', 'A concrete problem with a consequence earns attention.'),
        quiz('What is the main goal of an elevator pitch?', ['To close the investment', 'To explain every feature', 'To make the listener ask the next question', 'To present the financial model'], 2, 'Elevator pitch საუბრის დასაწყისია.', 'It opens the next conversation.'),
        quiz('Choose the clearest one-liner.', ['We leverage synergies in the wellness space.', 'We help clinics get more booked visits by answering patients online.', 'We are a platform of platforms.', 'We make healthcare better.'], 1, 'ვინ, რა სარგებელი, როგორ.', 'Who, which benefit, how.'),
      ],
      taskKa: 'დაწერე ინგლისურად შენი one-liner ("We help ... to ... by ...") და 30-წამიანი pitch (მაქს. 75 სიტყვა).',
      taskEn: 'Write your one-liner ("We help ... to ... by ...") and a 30-second pitch (75 words at most).',
      voice: drill('INVESTOR'),
    },
    {
      slug: 'hook-60-seconds',
      titleKa: '60-წამიანი pitch და მკაფიო პოზიციონირება',
      titleEn: 'The 60-second pitch and clear positioning',
      goalKa: '30-წამიანი ვერსია გააფართოვე ხუთ ნაბიჯად: Hook, Problem, Solution, Proof, Ask.',
      goalEn: 'Grow the 30-second version into five steps: hook, problem, solution, proof, ask.',
      outcomeKa: '60-წამიანი pitch, რომელსაც ტექსტის გარეშე ამბობ.',
      outcomeEn: 'A 60-second pitch you can say without reading.',
      phrases: [
        'Unlike general calendars, we are built only for clinics.',
        'We launched four months ago and already work with twelve clinics.',
        'Our customers are clinic owners who still book by phone.',
        'We are raising a pre-seed round to reach fifty clinics.',
        'I would love to send you a short demo this week.',
      ],
      antiPatterns: [
        anti('We have no competitors.', 'Clinics use paper and generic calendars today; we are built for how a front desk really works.', 'ინვესტორი "კონკურენტი არ გვყავს"-ს არ იჯერებს.', 'Investors do not believe "no competitors".'),
        anti('Our solution has many features such as A, B, C, D and E.', 'The one thing that matters: a patient books in under a minute.', 'ერთი მთავარი სარგებელი უფრო ამახსოვრდება.', 'One main benefit is remembered; a list is not.'),
        anti('So, yeah, that is basically it.', 'We are looking for introductions to private clinic networks.', 'დაასრულე მკაფიო თხოვნით.', 'End with a clear ask.'),
      ],
      sources: ['yc-pitch-talk', 'yt-hale', 'wiki-elevator'],
      quiz: [
        quiz('Which order works best for a 60-second pitch?', ['Team, financials, hook', 'Hook, problem, solution, proof, ask', 'Features, features, price', 'Ask, ask, ask'], 1, 'ისტორია პრობლემიდან თხოვნისკენ მიდის.', 'The story moves from the problem to the ask.'),
        quiz('Which sentence positions the company best?', ['We are for everyone.', 'Unlike generic calendars, we are built for private clinics.', 'We are the best.', 'We do many things.'], 1, '"Unlike X, we ..." აჩვენებს განსხვავებას.', '"Unlike X, we ..." shows the difference.'),
      ],
      taskKa: 'ჩაწერე 60-წამიანი pitch ხუთ ნაბიჯად, წაიკითხე ხმამაღლა და ამოიღე ყველა ზედმეტი სიტყვა.',
      taskEn: 'Write a 60-second pitch in five steps, read it aloud and cut every word you do not need.',
      voice: drill('INVESTOR'),
    },
  ],
};

export const PROBLEM_MODULE: CurriculumModule = {
  slug: 'problem',
  titleKa: 'მოდული 2: Problem, Solution და "Why Now?"',
  titleEn: 'Module 2: Problem, Solution & "Why Now?"',
  summaryEn: 'Articulate the pain, state the value proposition and explain why the market is ready now.',
  lessons: [
    {
      slug: 'problem-pain',
      titleKa: 'ტკივილის არტიკულაცია: ვის და რა უჯდება',
      titleEn: 'Articulating the pain: who has it and what it costs',
      goalKa: 'აღწერე პრობლემა კონკრეტული ადამიანის, სიხშირისა და ფასის მეშვეობით.',
      goalEn: 'Describe the problem through a specific person, how often it happens and what it costs.',
      outcomeKa: '3-წინადადებიანი problem statement ინგლისურად.',
      outcomeEn: 'A three-sentence problem statement in English.',
      phrases: [
        'The problem is that most clinics lose patients after the first call.',
        'This happens several times a day, not once a year.',
        'For a small clinic, that is a real loss of revenue.',
        'Today they solve it with paper notes and callbacks.',
        'We spoke to thirty clinic owners and heard the same story.',
      ],
      antiPatterns: [
        anti('People have problems with healthcare.', 'Receptionists at small clinics cannot answer calls while they serve patients.', 'კონკრეტული ადამიანი და სიტუაცია.', 'A specific person in a specific situation.'),
        anti('It is a very big problem, trust me.', 'We interviewed thirty clinic owners; most named missed calls first.', 'მტკიცებულება ენდობა, არა ხმის ტონი.', 'Evidence persuades, tone does not.'),
      ],
      sources: ['sequoia-plan', 'yc-seed-deck', 'wiki-value-prop'],
      quiz: [
        quiz('Which problem statement is strongest?', ['Healthcare is broken.', 'Receptionists miss calls while serving patients, so clinics lose bookings every day.', 'Clinics need AI.', 'There are many inefficiencies.'], 1, 'ვინ, რა ხდება, რა შედეგით.', 'Who, what happens, with what result.'),
        quiz('What makes a pain believable to an investor?', ['Strong adjectives', 'Evidence from real users', 'A long slide', 'A famous quote'], 1, 'რეალური მომხმარებლის მტკიცებულება.', 'Evidence from real users.'),
      ],
      taskKa: 'დაწერე შენი პრობლემა 3 წინადადებად: ვის აქვს, რამდენად ხშირად, რა უჯდება.',
      taskEn: 'Write your problem in 3 sentences: who has it, how often, what it costs.',
      voice: drill('INVESTOR'),
    },
    {
      slug: 'solution-why-now',
      titleKa: 'ღირებულების შეთავაზება და "Why now?"',
      titleEn: 'Value proposition and "Why now?"',
      goalKa: 'დააკავშირე გადაწყვეტა პრობლემასთან და ახსენი, რატომ არის ეს შესაძლებელი სწორედ ახლა.',
      goalEn: 'Tie the solution to the problem and explain why it is possible right now.',
      outcomeKa: 'Value proposition ერთ წინადადებაში და 2 არგუმენტი "why now"-სთვის.',
      outcomeEn: 'A one-sentence value proposition and two "why now" arguments.',
      phrases: [
        'Our solution lets patients book online at any hour.',
        'The result is fewer missed calls and a calmer front desk.',
        'Three years ago this was too expensive for a small clinic.',
        'Now patients expect to book from their phone.',
        'That is why the timing is right today.',
      ],
      antiPatterns: [
        anti('AI is trending, so now is the time.', 'Speech and messaging tools became cheap enough for a ten-person clinic to use.', '"Why now" უნდა ხსნიდეს ცვლილებას, არა მოდას.', '"Why now" must name a change, not a trend.'),
        anti('Our solution is very innovative.', 'A patient books in one minute and the clinic sees it instantly.', 'აჩვენე შედეგი.', 'Show the outcome.'),
      ],
      sources: ['sequoia-plan', 'yc-seed-deck', 'img-diffusion'],
      quiz: [
        quiz('Which is a real "Why now?" argument?', ['We are very motivated.', 'A change in cost or behaviour that did not exist a few years ago.', 'Our logo is new.', 'Investors like our sector.'], 1, 'ბაზარში ან ტექნოლოგიაში კონკრეტული ცვლილება.', 'A concrete change in the market or technology.'),
        quiz('A value proposition should state...', ['the company history', 'who gets which benefit and why it beats the alternative', 'the number of employees', 'the office address'], 1, 'ვინ, რა სარგებელი, რით სჯობს.', 'Who, which benefit, why better.'),
      ],
      taskKa: 'დაწერე: "For [customer] who [pain], [product] is [category] that [benefit]. Now, because [change]."',
      taskEn: 'Write: "For [customer] who [pain], [product] is [category] that [benefit]. Now, because [change]."',
      voice: roleplay('INVESTOR'),
    },
  ],
};
