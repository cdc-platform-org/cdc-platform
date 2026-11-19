/**
 * Spain. Sources: LOMLOE grading (insuficiente <5, suficiente 5, bien 6, notable 7–8,
 * sobresaliente 9–10) and PAU / EBAU Lengua Castellana y Literatura (comentario de
 * texto, texto argumentativo) https://www.educacionfpydeportes.gob.es
 */
import type { CurriculumProfile } from './types';

export const ES: CurriculumProfile = {
  id: 'ES',
  name: 'España',
  language: 'es',
  subject: 'Lengua Castellana y Literatura',
  gradeBands: [
    { id: 'primaria', label: 'Educación Primaria (1.º–6.º)', words: { min: 80, max: 200 } },
    { id: 'eso', label: 'ESO (1.º–4.º)', words: { min: 200, max: 450 } },
    { id: 'bachillerato', label: 'Bachillerato (1.º–2.º)', words: { min: 400, max: 800 } },
  ],
  scale: { label: 'Calificación 0–10', min: 0, max: 10, pass: 5, higherIsBetter: true, note: 'Insuficiente (<5), Suficiente (5), Bien (6), Notable (7–8), Sobresaliente (9–10).' },
  genres: [
    { id: 'analysis', label: 'Comentario de texto' },
    { id: 'argumentative', label: 'Texto argumentativo' },
    { id: 'comparative', label: 'Comentario comparativo' },
    { id: 'essay', label: 'Ensayo' },
    { id: 'composition', label: 'Redacción' },
  ],
  exams: ['PAU / EBAU, Lengua Castellana y Literatura: comentario de texto y texto argumentativo.'],
  criteria: [
    { id: 'content', label: 'Comprensión e interpretación', weight: 30, descriptor: 'Identifica tema, estructura e intención del texto con precisión.' },
    { id: 'argument', label: 'Argumentación y ejemplos', weight: 30, descriptor: 'Opinión razonada con argumentos y citas pertinentes.' },
    { id: 'structure', label: 'Estructura y coherencia', weight: 20, descriptor: 'Introducción, desarrollo y conclusión cohesionados.' },
    { id: 'language', label: 'Corrección lingüística', weight: 20, descriptor: 'Ortografía, gramática y puntuación correctas; léxico preciso.' },
  ],
  conventions: ['Spelling mistakes reduce the mark in the PAU.'],
};
