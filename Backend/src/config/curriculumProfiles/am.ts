/**
 * Armenia. Sources: general education 10-point grading scale (Ministry of Education,
 * Science, Culture and Sport); unified exams by the Assessment and Testing Center
 * (https://atc.am). Stages: elementary (1–4), middle (5–9), high (10–12). Guidance.
 */
import type { CurriculumProfile } from './types';

export const AM: CurriculumProfile = {
  id: 'AM',
  name: 'Հայաստան',
  language: 'hy',
  subject: 'Հայոց լեզու և գրականություն',
  gradeBands: [
    { id: 'tarrakan', label: 'Տարրական դպրոց (1–4)', words: { min: 60, max: 150 } },
    { id: 'mijin', label: 'Միջին դպրոց (5–9)', words: { min: 150, max: 300 } },
    { id: 'avag', label: 'Ավագ դպրոց (10–12)', words: { min: 250, max: 500 } },
  ],
  scale: { label: '10 բալանոց համակարգ', min: 1, max: 10, pass: 4, higherIsBetter: true, note: 'Schools mark 1–10; 4 is usually the minimum positive mark.' },
  genres: [
    { id: 'composition', label: 'Շարադրություն' },
    { id: 'analysis', label: 'Ստեղծագործության վերլուծություն' },
    { id: 'comparative', label: 'Համեմատական վերլուծություն' },
    { id: 'essay', label: 'Էսսե' },
    { id: 'argumentative', label: 'Դատողական շարադրություն' },
  ],
  exams: ['Միասնական քննություններ, հայոց լեզու և գրականություն (ԳԹԿ).'],
  criteria: [
    { id: 'content', label: 'Բովանդակություն և ստեղծագործության ընկալում', weight: 30, descriptor: 'Ճշգրիտ գիտի տեքստը և բացահայտում է խնդիրը։' },
    { id: 'argument', label: 'Դատողություն և օրինակներ', weight: 30, descriptor: 'Հիմնավորում է մտքերը տեքստից բերված օրինակներով ու մեջբերումներով։' },
    { id: 'structure', label: 'Կառուցվածք', weight: 20, descriptor: 'Ներածություն, հիմնական մաս, եզրակացություն, տրամաբանական կապեր։' },
    { id: 'language', label: 'Լեզու և ոճ', weight: 20, descriptor: 'Ուղղագրություն, քերականություն, կետադրություն։' },
  ],
  conventions: ['Quotations in «…» marks.'],
};
