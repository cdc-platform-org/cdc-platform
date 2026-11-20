/**
 * Section headings the server writes into Educator Hub Markdown (complex task,
 * year plan) so exports read in the teacher's language. 9 locales.
 */
import type { EducatorLanguage } from './educatorLanguage';

type ComplexLabels = Record<'task' | 'concepts' | 'keyQuestions' | 'subConcepts' | 'stages' | 'product' | 'criteria' | 'duration', string>;
type PlanLabels = Record<'theme' | 'hours' | 'concepts' | 'outcomes' | 'tasks' | 'total', string>;

const COMPLEX: Record<EducatorLanguage, ComplexLabels> = {
  ka: { task: 'დავალების პირობა', concepts: 'სამიზნე ცნებები', keyQuestions: 'საკვანძო შეკითხვები', subConcepts: 'ქვეცნებები / საკითხები', stages: 'ეტაპები და მხარდამჭერი აქტივობები', product: 'პროდუქტი', criteria: 'შეფასების კრიტერიუმები', duration: 'ხანგრძლივობა' },
  en: { task: 'Task statement', concepts: 'Target concepts', keyQuestions: 'Key questions', subConcepts: 'Sub-concepts / issues', stages: 'Stages and supporting activities', product: 'Product', criteria: 'Assessment criteria', duration: 'Duration' },
  de: { task: 'Aufgabenstellung', concepts: 'Zielkonzepte', keyQuestions: 'Leitfragen', subConcepts: 'Teilkonzepte / Themen', stages: 'Phasen und unterstützende Aktivitäten', product: 'Produkt', criteria: 'Bewertungskriterien', duration: 'Dauer' },
  es: { task: 'Enunciado de la tarea', concepts: 'Conceptos clave', keyQuestions: 'Preguntas clave', subConcepts: 'Subconceptos / temas', stages: 'Fases y actividades de apoyo', product: 'Producto', criteria: 'Criterios de evaluación', duration: 'Duración' },
  fr: { task: 'Consigne', concepts: 'Concepts cibles', keyQuestions: 'Questions clés', subConcepts: 'Sous-concepts / notions', stages: 'Étapes et activités d’appui', product: 'Production', criteria: 'Critères d’évaluation', duration: 'Durée' },
  uk: { task: 'Умова завдання', concepts: 'Цільові поняття', keyQuestions: 'Ключові питання', subConcepts: 'Підпоняття / питання', stages: 'Етапи та допоміжні активності', product: 'Продукт', criteria: 'Критерії оцінювання', duration: 'Тривалість' },
  tr: { task: 'Görev', concepts: 'Hedef kavramlar', keyQuestions: 'Anahtar sorular', subConcepts: 'Alt kavramlar / konular', stages: 'Aşamalar ve destek etkinlikleri', product: 'Ürün', criteria: 'Değerlendirme ölçütleri', duration: 'Süre' },
  az: { task: 'Tapşırığın şərti', concepts: 'Hədəf anlayışlar', keyQuestions: 'Əsas suallar', subConcepts: 'Alt anlayışlar / məsələlər', stages: 'Mərhələlər və dəstəkləyici fəaliyyətlər', product: 'Məhsul', criteria: 'Qiymətləndirmə meyarları', duration: 'Müddət' },
  hy: { task: 'Առաջադրանքի պայման', concepts: 'Թիրախային հասկացություններ', keyQuestions: 'Հիմնական հարցեր', subConcepts: 'Ենթահասկացություններ / հարցեր', stages: 'Փուլեր և աջակցող գործողություններ', product: 'Արդյունք', criteria: 'Գնահատման չափանիշներ', duration: 'Տևողություն' },
};

const PLAN: Record<EducatorLanguage, PlanLabels> = {
  ka: { theme: 'თემა', hours: 'საათი', concepts: 'ცნებები', outcomes: 'შედეგები', tasks: 'კომპლექსური დავალებები', total: 'სულ' },
  en: { theme: 'Theme', hours: 'Hours', concepts: 'Concepts', outcomes: 'Outcomes', tasks: 'Complex tasks', total: 'Total' },
  de: { theme: 'Thema', hours: 'Stunden', concepts: 'Konzepte', outcomes: 'Lernziele', tasks: 'Komplexe Aufgaben', total: 'Gesamt' },
  es: { theme: 'Tema', hours: 'Horas', concepts: 'Conceptos', outcomes: 'Resultados', tasks: 'Tareas complejas', total: 'Total' },
  fr: { theme: 'Thème', hours: 'Heures', concepts: 'Notions', outcomes: 'Objectifs', tasks: 'Tâches complexes', total: 'Total' },
  uk: { theme: 'Тема', hours: 'Години', concepts: 'Поняття', outcomes: 'Результати', tasks: 'Комплексні завдання', total: 'Разом' },
  tr: { theme: 'Tema', hours: 'Saat', concepts: 'Kavramlar', outcomes: 'Kazanımlar', tasks: 'Karmaşık görevler', total: 'Toplam' },
  az: { theme: 'Mövzu', hours: 'Saat', concepts: 'Anlayışlar', outcomes: 'Nəticələr', tasks: 'Kompleks tapşırıqlar', total: 'Cəmi' },
  hy: { theme: 'Թեմա', hours: 'Ժամ', concepts: 'Հասկացություններ', outcomes: 'Արդյունքներ', tasks: 'Համալիր առաջադրանքներ', total: 'Ընդամենը' },
};

export const complexTaskLabels = (language: EducatorLanguage) => COMPLEX[language];
export const yearPlanLabels = (language: EducatorLanguage) => PLAN[language];
