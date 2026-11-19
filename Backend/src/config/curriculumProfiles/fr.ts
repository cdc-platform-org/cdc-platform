/**
 * France. Sources: Ministère de l'Éducation nationale, épreuve anticipée de français
 * (commentaire de texte ou dissertation, notée sur 20) https://eduscol.education.fr ;
 * marks out of 20, 10 = moyenne.
 */
import type { CurriculumProfile } from './types';

export const FR: CurriculumProfile = {
  id: 'FR',
  name: 'France',
  language: 'fr',
  subject: 'Français',
  gradeBands: [
    { id: 'primaire', label: 'École élémentaire (CP–CM2)', words: { min: 80, max: 200 } },
    { id: 'college', label: 'Collège (6e–3e)', words: { min: 250, max: 600 } },
    { id: 'lycee', label: 'Lycée (2de–Terminale)', words: { min: 800, max: 1500 } },
  ],
  scale: { label: 'Note sur 20', min: 0, max: 20, pass: 10, higherIsBetter: true, note: 'Marks are out of 20; 10/20 is the pass (moyenne), 16+ is very good.' },
  genres: [
    { id: 'analysis', label: 'Commentaire de texte' },
    { id: 'argumentative', label: 'Dissertation' },
    { id: 'comparative', label: 'Étude comparée de deux textes' },
    { id: 'essay', label: 'Essai' },
    { id: 'composition', label: 'Rédaction' },
  ],
  exams: ['Épreuve anticipée de français (Première): commentaire ou dissertation, /20.', 'Diplôme national du brevet: rédaction.'],
  criteria: [
    { id: 'content', label: 'Compréhension et problématique', weight: 30, descriptor: 'Problématique pertinente, lecture juste et précise du ou des textes.' },
    { id: 'argument', label: 'Argumentation et citations', weight: 30, descriptor: 'Arguments développés, appuyés sur des citations analysées.' },
    { id: 'structure', label: 'Composition (plan)', weight: 20, descriptor: 'Introduction, plan clair en parties, transitions, conclusion avec ouverture.' },
    { id: 'language', label: 'Expression écrite', weight: 20, descriptor: 'Orthographe, syntaxe et vocabulaire maîtrisés, registre soutenu.' },
  ],
  conventions: ['Annoncer le plan dans l’introduction.', 'Citations entre guillemets « … ».'],
};
