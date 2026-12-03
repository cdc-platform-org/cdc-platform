/**
 * @fileoverview The fixed wording of an update e-mail in the nine site languages (subject prefix, greeting,
 * button, official footer, unsubscribe line). Course / workshop / announcement text itself is not here: it is
 * stored in Georgian and English only, see events.ts.
 *
 * The organisation name and the domain are the same in every language (they are the official sender identity).
 * Lives elsewhere: layout is in template.ts, language detection in locales.ts.
 */
import { UpdateLocale } from './locales';

export const ORG_NAME = 'ციფრული პროფესიების ცენტრი · CDC';
export const ORG_DOMAIN = 'cdc.org.ge';

export interface UpdateCopy {
  /** Short label per kind, used in the subject ("New course: …") and as the small heading in the mail. */
  kind: { course: string; training: string; update: string };
  hello: string;
  cta: { course: string; training: string; update: string };
  when: string;
  reason: string;
  unsubscribeLink: string;
  systemNote: string;
  unsubscribeButton: string;
}

export const UPDATE_COPY: Record<UpdateLocale, UpdateCopy> = {
  ka: {
    kind: { course: 'ახალი კურსი', training: 'ახალი ვორქშოპი', update: 'პლატფორმის სიახლე' },
    hello: 'გამარჯობა',
    cta: { course: 'კურსის ნახვა', training: 'ვორქშოპის ნახვა', update: 'დეტალურად' },
    when: 'თარიღი',
    reason: 'ეს წერილი მიიღეთ, რადგან ჩართული გაქვთ სიახლეებისა და განახლებების მიღება.',
    unsubscribeLink: 'გამოწერის გაუქმება',
    systemNote: 'სისტემურ წერილებს, მაგ. გადახდის დასტურსა და სერტიფიკატებს, კვლავ მიიღებთ.',
    unsubscribeButton: 'გამოწერის გაუქმება',
  },
  en: {
    kind: { course: 'New course', training: 'New workshop', update: 'Platform update' },
    hello: 'Hello',
    cta: { course: 'View course', training: 'View workshop', update: 'Learn more' },
    when: 'Date',
    reason: 'You are receiving this email because you have turned on news and platform updates.',
    unsubscribeLink: 'Unsubscribe',
    systemNote: 'You will still receive system emails, such as payment confirmations and certificates.',
    unsubscribeButton: 'Unsubscribe from updates',
  },
  de: {
    kind: { course: 'Neuer Kurs', training: 'Neuer Workshop', update: 'Plattform-Update' },
    hello: 'Hallo',
    cta: { course: 'Kurs ansehen', training: 'Workshop ansehen', update: 'Mehr erfahren' },
    when: 'Termin',
    reason: 'Sie erhalten diese E-Mail, weil Sie Neuigkeiten und Plattform-Updates aktiviert haben.',
    unsubscribeLink: 'Abmelden',
    systemNote: 'Systemmitteilungen, z. B. Zahlungsbestätigungen und Zertifikate, erhalten Sie weiterhin.',
    unsubscribeButton: 'Updates abbestellen',
  },
  fr: {
    kind: { course: 'Nouveau cours', training: 'Nouvel atelier', update: 'Mise à jour de la plateforme' },
    hello: 'Bonjour',
    cta: { course: 'Voir le cours', training: 'Voir l’atelier', update: 'En savoir plus' },
    when: 'Date',
    reason: 'Vous recevez cet e-mail car vous avez activé les actualités et les mises à jour de la plateforme.',
    unsubscribeLink: 'Se désabonner',
    systemNote: 'Vous continuerez à recevoir les e-mails système, par exemple les confirmations de paiement et les certificats.',
    unsubscribeButton: 'Se désabonner des actualités',
  },
  es: {
    kind: { course: 'Nuevo curso', training: 'Nuevo taller', update: 'Actualización de la plataforma' },
    hello: 'Hola',
    cta: { course: 'Ver curso', training: 'Ver taller', update: 'Más información' },
    when: 'Fecha',
    reason: 'Recibes este correo porque has activado las novedades y actualizaciones de la plataforma.',
    unsubscribeLink: 'Cancelar suscripción',
    systemNote: 'Seguirás recibiendo los correos del sistema, como las confirmaciones de pago y los certificados.',
    unsubscribeButton: 'Cancelar suscripción a las novedades',
  },
  tr: {
    kind: { course: 'Yeni kurs', training: 'Yeni atölye', update: 'Platform güncellemesi' },
    hello: 'Merhaba',
    cta: { course: 'Kursu görüntüle', training: 'Atölyeyi görüntüle', update: 'Daha fazla bilgi' },
    when: 'Tarih',
    reason: 'Bu e-postayı, haber ve platform güncellemelerini almayı açtığınız için alıyorsunuz.',
    unsubscribeLink: 'Abonelikten çık',
    systemNote: 'Ödeme onayları ve sertifikalar gibi sistem e-postalarını almaya devam edeceksiniz.',
    unsubscribeButton: 'Güncellemelerden çık',
  },
  az: {
    kind: { course: 'Yeni kurs', training: 'Yeni seminar', update: 'Platforma yeniliyi' },
    hello: 'Salam',
    cta: { course: 'Kursa bax', training: 'Seminara bax', update: 'Ətraflı' },
    when: 'Tarix',
    reason: 'Bu məktubu xəbərləri və platforma yeniliklərini almağı aktivləşdirdiyiniz üçün alırsınız.',
    unsubscribeLink: 'Abunəliyi ləğv et',
    systemNote: 'Ödəniş təsdiqi və sertifikatlar kimi sistem məktublarını almağa davam edəcəksiniz.',
    unsubscribeButton: 'Yeniliklərdən imtina et',
  },
  hy: {
    kind: { course: 'Նոր դասընթաց', training: 'Նոր սեմինար', update: 'Հարթակի թարմացում' },
    hello: 'Բարև',
    cta: { course: 'Դիտել դասընթացը', training: 'Դիտել սեմինարը', update: 'Իմանալ ավելին' },
    when: 'Ամսաթիվ',
    reason: 'Դուք ստանում եք այս նամակը, քանի որ միացրել եք նորությունների և հարթակի թարմացումների ստացումը։',
    unsubscribeLink: 'Չեղարկել բաժանորդագրությունը',
    systemNote: 'Համակարգային նամակները, օրինակ՝ վճարման հաստատումները և վկայականները, դուք կշարունակեք ստանալ։',
    unsubscribeButton: 'Չեղարկել բաժանորդագրությունը',
  },
  uk: {
    kind: { course: 'Новий курс', training: 'Новий воркшоп', update: 'Оновлення платформи' },
    hello: 'Вітаємо',
    cta: { course: 'Переглянути курс', training: 'Переглянути воркшоп', update: 'Докладніше' },
    when: 'Дата',
    reason: 'Ви отримали цей лист, бо ввімкнули отримання новин і оновлень платформи.',
    unsubscribeLink: 'Скасувати підписку',
    systemNote: 'Системні листи, наприклад підтвердження оплати та сертифікати, ви й надалі отримуватимете.',
    unsubscribeButton: 'Скасувати підписку на оновлення',
  },
};
