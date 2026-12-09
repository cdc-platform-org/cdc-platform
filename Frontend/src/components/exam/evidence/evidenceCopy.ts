/**
 * Exam violation evidence - every user-visible text of this feature, in the site's six inline-dictionary languages
 * (ka, en, de, es, fr, uk; tr/az/hy resolve to English through resolveLocale, like the rest of the exam pages).
 * Exports: candidateCopy (what the student reads and ticks before the exam), reviewCopy (what the exam owner sees in the report).
 * No emoji. The notice states what is stored, who can see it and for how long - keep it in step with the privacy policy
 * (Frontend/src/data/legal/privacy.ts) and with Backend services/examEvidence/policy.ts.
 */
import type { SupportedLocale } from '../../../utils/locale';

export interface CandidateCopy {
  /** Shown with the other proctoring rules; `days` is the server's retention period. */
  notice: (days: number) => string;
  consent: string;
  consentRequired: string;
}

export const candidateCopy: Record<SupportedLocale, CandidateCopy> = {
  ka: {
    notice: (d) =>
      `დარღვევის დაფიქსირებისას სისტემა ინახავს კამერის ერთ კადრს ამ მომენტისთვის, დარღვევის ტიპთან და დროსთან ერთად — შემოწმების მიზნით. კადრს ხედავს მხოლოდ გამოცდის ორგანიზატორი და პლატფორმის ადმინისტრატორი; ის ინახება ${d} დღე და შემდეგ ავტომატურად იშლება.`,
    consent: 'ვეთანხმები, რომ დარღვევის დაფიქსირებისას შეინახოს კამერის კადრი.',
    consentRequired: 'გამოცდის დასაწყებად დაადასტურეთ თანხმობა.',
  },
  en: {
    notice: (d) =>
      `When a violation is detected, the exam saves one camera picture from that moment, with the violation type and time, so it can be checked. Only the exam organizer and platform administrators can see it. It is kept for ${d} days and then deleted automatically.`,
    consent: 'I agree that a camera picture is saved when a violation is detected.',
    consentRequired: 'Tick the box to start the exam.',
  },
  de: {
    notice: (d) =>
      `Wird ein Verstoß erkannt, speichert die Prüfung ein Kamerabild aus diesem Moment samt Art und Zeitpunkt des Verstoßes, damit er überprüft werden kann. Nur die Prüfungsleitung und Plattform-Administratoren können es sehen. Es wird ${d} Tage aufbewahrt und danach automatisch gelöscht.`,
    consent: 'Ich bin damit einverstanden, dass bei einem erkannten Verstoß ein Kamerabild gespeichert wird.',
    consentRequired: 'Setzen Sie den Haken, um die Prüfung zu starten.',
  },
  es: {
    notice: (d) =>
      `Cuando se detecta una infracción, el examen guarda una imagen de la cámara de ese momento, junto con el tipo y la hora de la infracción, para poder revisarla. Solo el organizador del examen y los administradores de la plataforma pueden verla. Se conserva ${d} días y después se elimina automáticamente.`,
    consent: 'Acepto que se guarde una imagen de la cámara cuando se detecte una infracción.',
    consentRequired: 'Marque la casilla para empezar el examen.',
  },
  fr: {
    notice: (d) =>
      `Lorsqu'une infraction est détectée, l'examen enregistre une image de la caméra à ce moment, avec le type et l'heure de l'infraction, afin de pouvoir la vérifier. Seuls l'organisateur de l'examen et les administrateurs de la plateforme peuvent la voir. Elle est conservée ${d} jours puis supprimée automatiquement.`,
    consent: "J'accepte qu'une image de la caméra soit enregistrée lorsqu'une infraction est détectée.",
    consentRequired: "Cochez la case pour commencer l'examen.",
  },
  uk: {
    notice: (d) =>
      `Коли виявляється порушення, іспит зберігає один кадр з камери в цей момент разом із типом і часом порушення — для перевірки. Бачити його можуть лише організатор іспиту та адміністратори платформи. Кадр зберігається ${d} днів, після чого автоматично видаляється.`,
    consent: 'Я погоджуюся, що під час виявлення порушення зберігається кадр з камери.',
    consentRequired: 'Поставте позначку, щоб почати іспит.',
  },
};

type TypeLabels = Record<'TAB_SWITCH' | 'COPY_PASTE' | 'FULLSCREEN_EXIT' | 'FACE_MISSING' | 'MULTIPLE_FACES' | 'LOOKING_AWAY' | 'BACKGROUND_VOICE', string>;

export interface ReviewCopy {
  title: string;
  hint: (days: number) => string;
  show: (n: number) => string;
  hide: string;
  empty: string;
  loading: string;
  loadFailed: string;
  retry: string;
  unavailable: string;
  open: string;
  close: string;
  confidence: string;
  severity: { LOW: string; MEDIUM: string; HIGH: string };
  types: TypeLabels;
  deleteAll: string;
  deleteConfirm: string;
  deleted: string;
}

export const reviewCopy: Record<SupportedLocale, ReviewCopy> = {
  ka: {
    title: 'დარღვევების კადრები',
    hint: (d) => `კადრები ინახება ${d} დღე და შემდეგ ავტომატურად იშლება. ხედავს მხოლოდ გამოცდის მფლობელი და ადმინისტრატორი.`,
    show: (n) => `კადრების ნახვა (${n})`,
    hide: 'დამალვა',
    empty: 'ამ მცდელობისთვის კადრი არ შენახულა.',
    loading: 'იტვირთება...',
    loadFailed: 'კადრების ჩატვირთვა ვერ მოხერხდა.',
    retry: 'ხელახლა',
    unavailable: 'კადრი მიუწვდომელია (შესაძლოა ვადა გაუვიდა).',
    open: 'გადიდება',
    close: 'დახურვა',
    confidence: 'სიზუსტე',
    severity: { LOW: 'დაბალი', MEDIUM: 'საშუალო', HIGH: 'მაღალი' },
    types: {
      TAB_SWITCH: 'ტაბის ან ფანჯრის გადართვა',
      COPY_PASTE: 'ტექსტის ჩასმა',
      FULLSCREEN_EXIT: 'სრული ეკრანიდან გამოსვლა',
      FACE_MISSING: 'სახე არ ჩანს',
      MULTIPLE_FACES: 'რამდენიმე სახე კადრში',
      LOOKING_AWAY: 'მზერის გადახრა',
      BACKGROUND_VOICE: 'გარე ხმა',
    },
    deleteAll: 'ყველა კადრის წაშლა',
    deleteConfirm: 'წაიშალოს ამ მცდელობის ყველა კადრი? ეს მოქმედება შეუქცევადია.',
    deleted: 'კადრები წაიშალა.',
  },
  en: {
    title: 'Violation pictures',
    hint: (d) => `Pictures are kept for ${d} days and then deleted automatically. Only the exam owner and administrators can see them.`,
    show: (n) => `View pictures (${n})`,
    hide: 'Hide',
    empty: 'No picture was saved for this attempt.',
    loading: 'Loading...',
    loadFailed: 'Could not load the pictures.',
    retry: 'Retry',
    unavailable: 'Picture unavailable (it may have expired).',
    open: 'Enlarge',
    close: 'Close',
    confidence: 'Confidence',
    severity: { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' },
    types: {
      TAB_SWITCH: 'Tab or window switch',
      COPY_PASTE: 'Paste attempt',
      FULLSCREEN_EXIT: 'Left full screen',
      FACE_MISSING: 'Face not visible',
      MULTIPLE_FACES: 'Several faces in frame',
      LOOKING_AWAY: 'Looking away',
      BACKGROUND_VOICE: 'Background voice',
    },
    deleteAll: 'Delete all pictures',
    deleteConfirm: 'Delete every picture of this attempt? This cannot be undone.',
    deleted: 'Pictures deleted.',
  },
  de: {
    title: 'Bilder zu Verstößen',
    hint: (d) => `Die Bilder werden ${d} Tage aufbewahrt und danach automatisch gelöscht. Nur die Prüfungsleitung und Administratoren können sie sehen.`,
    show: (n) => `Bilder ansehen (${n})`,
    hide: 'Ausblenden',
    empty: 'Für diesen Versuch wurde kein Bild gespeichert.',
    loading: 'Wird geladen...',
    loadFailed: 'Die Bilder konnten nicht geladen werden.',
    retry: 'Erneut versuchen',
    unavailable: 'Bild nicht verfügbar (möglicherweise abgelaufen).',
    open: 'Vergrößern',
    close: 'Schließen',
    confidence: 'Sicherheit',
    severity: { LOW: 'Niedrig', MEDIUM: 'Mittel', HIGH: 'Hoch' },
    types: {
      TAB_SWITCH: 'Tab- oder Fensterwechsel',
      COPY_PASTE: 'Einfügeversuch',
      FULLSCREEN_EXIT: 'Vollbild verlassen',
      FACE_MISSING: 'Gesicht nicht sichtbar',
      MULTIPLE_FACES: 'Mehrere Gesichter im Bild',
      LOOKING_AWAY: 'Blick abgewendet',
      BACKGROUND_VOICE: 'Stimme im Hintergrund',
    },
    deleteAll: 'Alle Bilder löschen',
    deleteConfirm: 'Alle Bilder dieses Versuchs löschen? Das kann nicht rückgängig gemacht werden.',
    deleted: 'Bilder gelöscht.',
  },
  es: {
    title: 'Imágenes de infracciones',
    hint: (d) => `Las imágenes se conservan ${d} días y después se eliminan automáticamente. Solo el propietario del examen y los administradores pueden verlas.`,
    show: (n) => `Ver imágenes (${n})`,
    hide: 'Ocultar',
    empty: 'No se guardó ninguna imagen de este intento.',
    loading: 'Cargando...',
    loadFailed: 'No se pudieron cargar las imágenes.',
    retry: 'Reintentar',
    unavailable: 'Imagen no disponible (puede haber caducado).',
    open: 'Ampliar',
    close: 'Cerrar',
    confidence: 'Confianza',
    severity: { LOW: 'Baja', MEDIUM: 'Media', HIGH: 'Alta' },
    types: {
      TAB_SWITCH: 'Cambio de pestaña o ventana',
      COPY_PASTE: 'Intento de pegar',
      FULLSCREEN_EXIT: 'Salida de pantalla completa',
      FACE_MISSING: 'Rostro no visible',
      MULTIPLE_FACES: 'Varios rostros en cámara',
      LOOKING_AWAY: 'Mirada desviada',
      BACKGROUND_VOICE: 'Voz de fondo',
    },
    deleteAll: 'Eliminar todas las imágenes',
    deleteConfirm: '¿Eliminar todas las imágenes de este intento? No se puede deshacer.',
    deleted: 'Imágenes eliminadas.',
  },
  fr: {
    title: 'Images des infractions',
    hint: (d) => `Les images sont conservées ${d} jours puis supprimées automatiquement. Seuls le propriétaire de l'examen et les administrateurs peuvent les voir.`,
    show: (n) => `Voir les images (${n})`,
    hide: 'Masquer',
    empty: "Aucune image n'a été enregistrée pour cette tentative.",
    loading: 'Chargement...',
    loadFailed: 'Impossible de charger les images.',
    retry: 'Réessayer',
    unavailable: 'Image indisponible (elle a peut-être expiré).',
    open: 'Agrandir',
    close: 'Fermer',
    confidence: 'Confiance',
    severity: { LOW: 'Faible', MEDIUM: 'Moyenne', HIGH: 'Élevée' },
    types: {
      TAB_SWITCH: "Changement d'onglet ou de fenêtre",
      COPY_PASTE: 'Tentative de collage',
      FULLSCREEN_EXIT: 'Sortie du plein écran',
      FACE_MISSING: 'Visage non visible',
      MULTIPLE_FACES: 'Plusieurs visages dans le cadre',
      LOOKING_AWAY: 'Regard détourné',
      BACKGROUND_VOICE: 'Voix en arrière-plan',
    },
    deleteAll: 'Supprimer toutes les images',
    deleteConfirm: 'Supprimer toutes les images de cette tentative ? Cette action est irréversible.',
    deleted: 'Images supprimées.',
  },
  uk: {
    title: 'Кадри порушень',
    hint: (d) => `Кадри зберігаються ${d} днів і потім автоматично видаляються. Бачити їх можуть лише власник іспиту та адміністратори.`,
    show: (n) => `Переглянути кадри (${n})`,
    hide: 'Сховати',
    empty: 'Для цієї спроби кадр не збережено.',
    loading: 'Завантаження...',
    loadFailed: 'Не вдалося завантажити кадри.',
    retry: 'Повторити',
    unavailable: 'Кадр недоступний (можливо, термін минув).',
    open: 'Збільшити',
    close: 'Закрити',
    confidence: 'Точність',
    severity: { LOW: 'Низька', MEDIUM: 'Середня', HIGH: 'Висока' },
    types: {
      TAB_SWITCH: 'Перемикання вкладки або вікна',
      COPY_PASTE: 'Спроба вставити текст',
      FULLSCREEN_EXIT: 'Вихід із повного екрана',
      FACE_MISSING: 'Обличчя не видно',
      MULTIPLE_FACES: 'Кілька облич у кадрі',
      LOOKING_AWAY: 'Погляд убік',
      BACKGROUND_VOICE: 'Сторонній голос',
    },
    deleteAll: 'Видалити всі кадри',
    deleteConfirm: 'Видалити всі кадри цієї спроби? Цю дію не можна скасувати.',
    deleted: 'Кадри видалено.',
  },
};
