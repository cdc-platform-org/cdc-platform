/**
 * Georgia. Sources (checked 2026-11-19):
 *  - NAEC, "როგორ მოვემზადოთ ერთიანი ეროვნული გამოცდებისათვის — ქართული ენა და
 *    ლიტერატურა" (2025): test = text editing (16) + reading comprehension on ONE of
 *    TWO offered literary texts + written task (34) about that same chosen text;
 *    max 60 points, 3 hours. Written task: argue clearly with examples, logical
 *    paragraphs, literary-language norms; not marked if limited to 4–5
 *    sentences; ≤150 words is not marked for language; retelling instead of
 *    analysis is not credited. https://www.etaloni.ge/files_inner/6410… (NAEC booklet mirror)
 *  - NAEC 2026 general criteria: the Literature exam also checks "similarities and
 *    differences between literary works and comparative analysis".
 *    https://www.etaloni.ge/files_inner/6826erovnulikriteriumebi.pdf
 *  - General Education law / National Curriculum: academic achievement is graded
 *    on a 10-point system with five levels; stages I–VI, VII–IX, X–XII.
 *    https://matsne.gov.ge (ეროვნული სასწავლო გეგმა)
 * Word ranges per band are school-practice guidance, not law.
 */
import type { CurriculumProfile } from './types';

export const GE: CurriculumProfile = {
  id: 'GE',
  name: 'საქართველო',
  language: 'ka',
  subject: 'ქართული ენა და ლიტერატურა',
  gradeBands: [
    { id: 'primary', label: 'დაწყებითი საფეხური (I–VI)', words: { min: 80, max: 150 } },
    { id: 'basic', label: 'საბაზო საფეხური (VII–IX)', words: { min: 150, max: 250 } },
    { id: 'secondary', label: 'საშუალო საფეხური (X–XII)', words: { min: 250, max: 400 } },
  ],
  scale: {
    label: '10-ქულიანი სისტემა',
    min: 1,
    max: 10,
    pass: 5,
    higherIsBetter: true,
    note: 'Georgian schools grade on a 1–10 scale with five achievement levels (9–10 very high, 7–8 high, 5–6 medium, 3–4 low, 1–2 very low); 5 is the usual pass mark.',
  },
  genres: [
    { id: 'argumentative', label: 'მსჯელობითი თხზულება (პრობლემაზე მსჯელობა ნაწარმოების საფუძველზე)' },
    { id: 'analysis', label: 'ლიტერატურული ნაწარმოების ანალიზი' },
    { id: 'comparative', label: 'შედარებითი ანალიზი (ორი ნაწარმოები / თემა)' },
    { id: 'essay', label: 'ესე' },
    { id: 'composition', label: 'თხზულება მოცემულ თემაზე' },
  ],
  exams: [
    'ერთიანი ეროვნული გამოცდა — ქართული ენა და ლიტერატურა: ორი ტექსტიდან ერთის არჩევა და მასზე დაფუძნებული წერითი დავალება (34 ქულა).',
    'ერთიანი ეროვნული გამოცდა — ლიტერატურა: ნაწარმოებებს შორის მსგავსება-განსხვავებისა და შედარებითი ანალიზის უნარი.',
  ],
  criteria: [
    { id: 'content', label: 'ნაწარმოების ცოდნა და პრობლემის გააზრება', weight: 30, descriptor: 'ზუსტად იცნობს ტექსტს, სწორად გამოკვეთს პირობაში დასმულ პრობლემას და ამ პრობლემის მიხედვით აანალიზებს — შინაარსის გადმოცემის ნაცვლად.' },
    { id: 'argument', label: 'მსჯელობა და არგუმენტაცია', weight: 30, descriptor: 'აზრს ნათლად და დასაბუთებულად აყალიბებს, არგუმენტებს ამყარებს ტექსტიდან მოტანილი მაგალითებითა და ციტატებით, ასაბუთებს საკუთარ დამოკიდებულებას და პრობლემის აქტუალურობას.' },
    { id: 'structure', label: 'კომპოზიცია და ლოგიკა', weight: 20, descriptor: 'ნაშრომს აქვს შესავალი, ძირითადი ნაწილი და დასკვნა; აბზაცებით დანაწევრებულია, აზრები ლოგიკურად მიჰყვება ერთმანეთს, ფუჭსიტყვაობა არ არის.' },
    { id: 'language', label: 'ენობრივი გამართულობა', weight: 20, descriptor: 'დაცულია სალიტერატურო ენის ნორმები: მართლწერა, გრამატიკა, პუნქტუაცია; სტილი შეესაბამება ჟანრს, ლექსიკა მრავალფეროვანია.' },
  ],
  conventions: [
    'Retelling or paraphrasing the plot instead of analysing it earns no credit for content (NAEC).',
    'A text limited to 4–5 sentences is not marked; a text of 150 words or fewer is not marked for language (NAEC exam rule — apply as guidance for X–XII).',
    'Quotations from the work must be accurate and placed in Georgian quotation marks „…“.',
    'Use the Georgian literary-language norms (სალიტერატურო ენის ნორმები) for spelling and punctuation.',
    'A school learner is "მოსწავლე" (never "სტუდენტი", which means a university student).',
  ],
};
