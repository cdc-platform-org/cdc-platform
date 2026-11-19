/**
 * Türkiye. Sources: MEB secondary education regulation, 0–100 scale with 50 = pass
 * (85–100 pekiyi, 70–84 iyi, 60–69 orta, 50–59 geçer, 0–49 geçmez); primary grades
 * 1–4 use descriptive marks. Türk Dili ve Edebiyatı written genres.
 */
import type { CurriculumProfile } from './types';

export const TR: CurriculumProfile = {
  id: 'TR',
  name: 'Türkiye',
  language: 'tr',
  subject: 'Türk Dili ve Edebiyatı',
  gradeBands: [
    { id: 'ilkokul', label: 'İlkokul (1–4)', words: { min: 60, max: 150 } },
    { id: 'ortaokul', label: 'Ortaokul (5–8)', words: { min: 150, max: 350 } },
    { id: 'lise', label: 'Lise (9–12)', words: { min: 300, max: 600 } },
  ],
  scale: { label: '100 puan', min: 0, max: 100, pass: 50, higherIsBetter: true, note: '85–100 pekiyi, 70–84 iyi, 60–69 orta, 50–59 geçer, 0–49 geçmez.' },
  genres: [
    { id: 'composition', label: 'Kompozisyon' },
    { id: 'argumentative', label: 'Tartışmacı / kanıtlayıcı metin' },
    { id: 'analysis', label: 'Edebî metin çözümlemesi' },
    { id: 'comparative', label: 'Karşılaştırmalı inceleme' },
    { id: 'essay', label: 'Deneme' },
  ],
  exams: ['LGS and YKS are multiple-choice; written school exams use kompozisyon and text analysis.'],
  criteria: [
    { id: 'content', label: 'İçerik ve metni anlama', weight: 30, descriptor: 'Konuyu ve ana düşünceyi doğru kavrar, metne bağlı kalır.' },
    { id: 'argument', label: 'Düşünceyi geliştirme ve örnekler', weight: 30, descriptor: 'Görüşünü örnekler ve alıntılarla destekler.' },
    { id: 'structure', label: 'Plan (giriş, gelişme, sonuç)', weight: 20, descriptor: 'Paragraflar arasında tutarlı geçişler; açık bir sonuç.' },
    { id: 'language', label: 'Dil ve anlatım', weight: 20, descriptor: 'Yazım ve noktalama kurallarına uyum, akıcı anlatım.' },
  ],
  conventions: ['Follow the TDK spelling guide.'],
};
