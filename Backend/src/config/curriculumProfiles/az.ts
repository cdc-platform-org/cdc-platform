/**
 * Azerbaijan. Sources: general education 5-point scale (5 əla, 4 yaxşı, 3 kafi,
 * 2 qeyri-kafi) per the Ministry of Science and Education; DİM (State Examination
 * Center) Azərbaycan dili / ədəbiyyat exams. Stages: ibtidai (1–4), ümumi orta
 * (5–9), tam orta (10–11). Guidance; verify school-specific rules.
 */
import type { CurriculumProfile } from './types';

export const AZ: CurriculumProfile = {
  id: 'AZ',
  name: 'Azərbaycan',
  language: 'az',
  subject: 'Azərbaycan dili və ədəbiyyat',
  gradeBands: [
    { id: 'ibtidai', label: 'İbtidai təhsil (1–4)', words: { min: 60, max: 150 } },
    { id: 'umumi', label: 'Ümumi orta təhsil (5–9)', words: { min: 150, max: 300 } },
    { id: 'tam', label: 'Tam orta təhsil (10–11)', words: { min: 250, max: 450 } },
  ],
  scale: { label: '5 ballıq sistem', min: 2, max: 5, pass: 3, higherIsBetter: true, note: '5 əla, 4 yaxşı, 3 kafi (pass), 2 qeyri-kafi.' },
  genres: [
    { id: 'composition', label: 'İnşa' },
    { id: 'essay', label: 'Esse' },
    { id: 'analysis', label: 'Bədii əsərin təhlili' },
    { id: 'comparative', label: 'Müqayisəli təhlil' },
    { id: 'argumentative', label: 'Mühakimə xarakterli yazı' },
  ],
  exams: ['DİM buraxılış və qəbul imtahanları: Azərbaycan dili və ədəbiyyat.'],
  criteria: [
    { id: 'content', label: 'Məzmun və əsəri anlama', weight: 30, descriptor: 'Mövzunu və əsəri dəqiq anlayır, problemi düzgün müəyyən edir.' },
    { id: 'argument', label: 'Mühakimə və nümunələr', weight: 30, descriptor: 'Fikirlərini əsərdən nümunə və sitatlarla əsaslandırır.' },
    { id: 'structure', label: 'Quruluş', weight: 20, descriptor: 'Giriş, əsas hissə və nəticə; məntiqi ardıcıllıq.' },
    { id: 'language', label: 'Dil və üslub', weight: 20, descriptor: 'Orfoqrafiya, qrammatika və durğu işarələri qaydalarına əməl edir.' },
  ],
  conventions: ['Quotations in quotation marks.'],
};
