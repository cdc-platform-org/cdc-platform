// Translations of the marketing planner's "+ Facebook / + Instagram / + both"
// buttons (pages/admin/marketing-planner.tsx) into the 7 non-KA/EN site
// locales. Keys = the English source strings; KA lives in ../ka/plannerPublish.ts.
type Dict = Record<string, string>;

const de: Dict = {
  'Facebook post': 'Facebook-Beitrag',
  'Instagram post': 'Instagram-Beitrag',
  'Both (FB + IG)': 'Beide (FB + IG)',
  'Adds a new draft to this week; existing posts stay.': 'Fügt dieser Woche einen neuen Entwurf hinzu; vorhandene Beiträge bleiben.',
  'The agent is writing the new post; it appears here in about a minute.': 'Der Agent schreibt den neuen Beitrag; er erscheint hier in etwa einer Minute.',
  'Could not start the new post.': 'Der neue Beitrag konnte nicht gestartet werden.',
};

const es: Dict = {
  'Facebook post': 'Publicación de Facebook',
  'Instagram post': 'Publicación de Instagram',
  'Both (FB + IG)': 'Ambas (FB + IG)',
  'Adds a new draft to this week; existing posts stay.': 'Añade un borrador nuevo a esta semana; las publicaciones existentes se mantienen.',
  'The agent is writing the new post; it appears here in about a minute.': 'El agente está escribiendo la nueva publicación; aparecerá aquí en un minuto aproximadamente.',
  'Could not start the new post.': 'No se pudo iniciar la nueva publicación.',
};

const fr: Dict = {
  'Facebook post': 'Publication Facebook',
  'Instagram post': 'Publication Instagram',
  'Both (FB + IG)': 'Les deux (FB + IG)',
  'Adds a new draft to this week; existing posts stay.': 'Ajoute un nouveau brouillon à cette semaine ; les publications existantes restent.',
  'The agent is writing the new post; it appears here in about a minute.': "L'agent rédige la nouvelle publication ; elle apparaîtra ici dans une minute environ.",
  'Could not start the new post.': "Impossible de lancer la nouvelle publication.",
};

const uk: Dict = {
  'Facebook post': 'Допис у Facebook',
  'Instagram post': 'Допис в Instagram',
  'Both (FB + IG)': 'Обидва (FB + IG)',
  'Adds a new draft to this week; existing posts stay.': 'Додає нову чернетку до цього тижня; наявні дописи залишаються.',
  'The agent is writing the new post; it appears here in about a minute.': 'Агент пише новий допис; він з’явиться тут приблизно за хвилину.',
  'Could not start the new post.': 'Не вдалося почати створення нового допису.',
};

const tr: Dict = {
  'Facebook post': 'Facebook gönderisi',
  'Instagram post': 'Instagram gönderisi',
  'Both (FB + IG)': 'İkisi de (FB + IG)',
  'Adds a new draft to this week; existing posts stay.': 'Bu haftaya yeni bir taslak ekler; mevcut gönderiler kalır.',
  'The agent is writing the new post; it appears here in about a minute.': 'Ajan yeni gönderiyi yazıyor; yaklaşık bir dakika içinde burada görünecek.',
  'Could not start the new post.': 'Yeni gönderi başlatılamadı.',
};

const hy: Dict = {
  'Facebook post': 'Facebook գրառում',
  'Instagram post': 'Instagram գրառում',
  'Both (FB + IG)': 'Երկուսն էլ (FB + IG)',
  'Adds a new draft to this week; existing posts stay.': 'Ավելացնում է նոր սևագիր այս շաբաթին. առկա գրառումները մնում են։',
  'The agent is writing the new post; it appears here in about a minute.': 'Գործակալը գրում է նոր գրառումը. այն այստեղ կհայտնվի մոտ մեկ րոպեից։',
  'Could not start the new post.': 'Չհաջողվեց սկսել նոր գրառումը։',
};

const az: Dict = {
  'Facebook post': 'Facebook paylaşımı',
  'Instagram post': 'Instagram paylaşımı',
  'Both (FB + IG)': 'Hər ikisi (FB + IG)',
  'Adds a new draft to this week; existing posts stay.': 'Bu həftəyə yeni qaralama əlavə edir; mövcud paylaşımlar qalır.',
  'The agent is writing the new post; it appears here in about a minute.': 'Agent yeni paylaşımı yazır; təxminən bir dəqiqəyə burada görünəcək.',
  'Could not start the new post.': 'Yeni paylaşımı başlatmaq mümkün olmadı.',
};

export const PLANNER_ADD = { de, es, fr, uk, tr, hy, az };
