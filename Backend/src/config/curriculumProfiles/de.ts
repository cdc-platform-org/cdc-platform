/**
 * Germany. Sources: KMK Bildungsstandards Deutsch (Sek I / Allgemeine Hochschulreife):
 * Erörterung, Interpretation/Analyse, Vergleich literarischer Texte
 * https://www.kmk.org/themen/qualitaetssicherung-in-schulen/bildungsstandards.html ;
 * school marks 1 (sehr gut) – 6 (ungenügend), 4 = ausreichend; Oberstufe 0–15 Punkte.
 */
import type { CurriculumProfile } from './types';

export const DE: CurriculumProfile = {
  id: 'DE',
  name: 'Deutschland',
  language: 'de',
  subject: 'Deutsch',
  gradeBands: [
    { id: 'grundschule', label: 'Grundschule (Klasse 1–4)', words: { min: 80, max: 200 } },
    { id: 'sek1', label: 'Sekundarstufe I (Klasse 5–10)', words: { min: 250, max: 600 } },
    { id: 'sek2', label: 'Sekundarstufe II / Oberstufe', words: { min: 700, max: 1500 } },
  ],
  scale: { label: 'Noten 1–6 (Oberstufe 0–15 Punkte)', min: 1, max: 6, pass: 4, higherIsBetter: false, note: '1 = sehr gut, 2 = gut, 3 = befriedigend, 4 = ausreichend (bestanden), 5 = mangelhaft, 6 = ungenügend. Lower is better.' },
  genres: [
    { id: 'argumentative', label: 'Erörterung (frei oder textgebunden)' },
    { id: 'analysis', label: 'Textanalyse / Interpretation' },
    { id: 'comparative', label: 'Vergleichende Analyse (z. B. Gedichtvergleich)' },
    { id: 'essay', label: 'Essay' },
    { id: 'composition', label: 'Inhaltsangabe' },
  ],
  exams: ['Abitur Deutsch: Interpretation, Erörterung, Vergleich.', 'Mittlerer Schulabschluss: schriftliche Prüfung Deutsch.'],
  criteria: [
    { id: 'content', label: 'Inhalt und Textverständnis', weight: 35, descriptor: 'Erfasst den Text genau und bearbeitet die Aufgabenstellung vollständig.' },
    { id: 'argument', label: 'Argumentation und Textbelege', weight: 25, descriptor: 'Thesen werden begründet und mit korrekt zitierten Textbelegen gestützt.' },
    { id: 'structure', label: 'Aufbau', weight: 20, descriptor: 'Einleitung, Hauptteil und Schluss; schlüssige Gliederung und Überleitungen.' },
    { id: 'language', label: 'Sprachliche Darstellung', weight: 20, descriptor: 'Sachlicher Stil, korrekte Rechtschreibung, Grammatik und Zeichensetzung.' },
  ],
  conventions: ['Zitate mit Zeilenangabe (Z.) belegen.', 'Mark 1 is the best: convert the total accordingly (high percentage = low mark).'],
};
