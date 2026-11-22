/**
 * Ukraine. Sources: 12-point school scale (10–12 high, 7–9 sufficient, 4–6 average,
 * 1–3 initial) per MoE assessment criteria (see also AACRAO EDGE, Ukraine);
 * NMT/ZNO Ukrainian language and literature, own statement (твір-роздум)
 * https://testportal.gov.ua
 */
import type { CurriculumProfile } from './types';

export const UA: CurriculumProfile = {
  id: 'UA',
  name: 'Україна',
  language: 'uk',
  subject: 'Українська мова та література',
  gradeBands: [
    { id: 'pochatkova', label: 'Початкова школа (1–4)', words: { min: 60, max: 150 } },
    { id: 'bazova', label: 'Базова школа (5–9)', words: { min: 150, max: 350 } },
    { id: 'profilna', label: 'Профільна школа (10–11/12)', words: { min: 300, max: 600 } },
  ],
  scale: { label: '12-бальна шкала', min: 1, max: 12, pass: 4, higherIsBetter: true, note: '10–12 високий, 7–9 достатній, 4–6 середній, 1–3 початковий рівень.' },
  genres: [
    { id: 'argumentative', label: 'Твір-роздум' },
    { id: 'analysis', label: 'Аналіз художнього твору' },
    { id: 'comparative', label: 'Порівняльна характеристика (два твори / герої)' },
    { id: 'essay', label: 'Есе' },
    { id: 'composition', label: 'Твір на задану тему' },
  ],
  exams: ['НМТ / ЗНО, українська мова та література: власне висловлення (твір-роздум).'],
  criteria: [
    { id: 'content', label: 'Зміст і розуміння твору', weight: 30, descriptor: 'Точне знання тексту, розкриття теми і проблеми.' },
    { id: 'argument', label: 'Аргументація та приклади', weight: 30, descriptor: 'Чітка теза, переконливі аргументи з прикладами й цитатами.' },
    { id: 'structure', label: 'Логіка і композиція', weight: 20, descriptor: 'Вступ, основна частина, висновок; логічні переходи.' },
    { id: 'language', label: 'Мовне оформлення', weight: 20, descriptor: 'Правопис, граматика, пунктуація, стилістична доречність.' },
  ],
  conventions: ['Quotations in «…» marks.'],
};
