/**
 * The words of the "Audio & Karaoke Studio" card on the My Tools page, in all nine site languages. They are kept here (and keyed
 * by the exact site locale) instead of in the page's own dictionary, because that one only knows six languages and folds
 * Turkish, Armenian and Azerbaijani into English. Not here: the studio's own screens (translations in audioStudio*.json).
 */
export interface AudioStudioCardCopy {
  /** Heading of the section the card sits in. */
  section: string;
  title: string;
  description: string;
  /** The chip on the card. */
  free: string;
  open: string;
}

const EN: AudioStudioCardCopy = {
  section: 'Free tools',
  title: 'Audio & Karaoke Studio',
  description: 'Change key and speed, mix stems, sing karaoke with synced lyrics and record your vocals. Everything runs in your browser.',
  free: 'Free',
  open: 'Open',
};

const COPY: Record<string, AudioStudioCardCopy> = {
  en: EN,
  ka: {
    section: 'უფასო ხელსაწყოები',
    title: 'აუდიო და კარაოკე სტუდია',
    description: 'შეცვალეთ ტონალობა და სიჩქარე, გააერთიანეთ სტემები, იმღერეთ კარაოკე სინქრონიზებული ტექსტით და ჩაიწერეთ ვოკალი. ყველაფერი თქვენს ბრაუზერში მუშაობს.',
    free: 'უფასო',
    open: 'გახსნა',
  },
  de: {
    section: 'Kostenlose Tools',
    title: 'Audio- & Karaoke-Studio',
    description: 'Tonart und Tempo ändern, Stems mischen, Karaoke mit synchronem Text singen und den Gesang aufnehmen. Alles läuft in deinem Browser.',
    free: 'Kostenlos',
    open: 'Öffnen',
  },
  es: {
    section: 'Herramientas gratuitas',
    title: 'Estudio de audio y karaoke',
    description: 'Cambia el tono y la velocidad, mezcla stems, canta karaoke con la letra sincronizada y graba tu voz. Todo funciona en tu navegador.',
    free: 'Gratis',
    open: 'Abrir',
  },
  fr: {
    section: 'Outils gratuits',
    title: 'Studio audio et karaoké',
    description: 'Changez la tonalité et la vitesse, mixez des stems, chantez en karaoké avec les paroles synchronisées et enregistrez votre voix. Tout fonctionne dans votre navigateur.',
    free: 'Gratuit',
    open: 'Ouvrir',
  },
  uk: {
    section: 'Безкоштовні інструменти',
    title: 'Аудіо- та караоке-студія',
    description: 'Змінюйте тональність і темп, мікшуйте стеми, співайте караоке із синхронним текстом і записуйте голос. Усе працює у вашому браузері.',
    free: 'Безкоштовно',
    open: 'Відкрити',
  },
  tr: {
    section: 'Ücretsiz araçlar',
    title: 'Ses ve Karaoke Stüdyosu',
    description: 'Tonu ve hızı değiştirin, stem\'leri karıştırın, senkronize sözlerle karaoke söyleyin ve sesinizi kaydedin. Her şey tarayıcınızda çalışır.',
    free: 'Ücretsiz',
    open: 'Aç',
  },
  hy: {
    section: 'Անվճար գործիքներ',
    title: 'Աուդիո և կարաոկե ստուդիա',
    description: 'Փոխեք տոնայնությունը և արագությունը, խառնեք ստեմները, երգեք կարաոկե համաժամեցված տեքստով և ձայնագրեք ձեր ձայնը: Ամեն ինչ աշխատում է ձեր բրաուզերում։',
    free: 'Անվճար',
    open: 'Բացել',
  },
  az: {
    section: 'Pulsuz alətlər',
    title: 'Audio və Karaoke Studiyası',
    description: 'Tonu və sürəti dəyişin, stemləri qarışdırın, sinxron sözlərlə karaoke oxuyun və səsinizi yazın. Hər şey brauzerinizdə işləyir.',
    free: 'Pulsuz',
    open: 'Aç',
  },
};

/** `locale` is Next's `router.locale` ("ka", "tr", ...); anything unknown gets English. */
export function audioStudioCardCopy(locale: string | undefined): AudioStudioCardCopy {
  return (locale && COPY[locale]) || EN;
}

export const AUDIO_STUDIO_HREF = '/dashboard/tools/audio-studio';
