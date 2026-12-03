/**
 * @fileoverview The nine site languages for update e-mails (mirrors next-i18next.config.js).
 *
 * Why not utils/notificationLocale.ts: that helper collapses every language to ka | en, which is right for the
 * old transactional notices but wrong for update e-mails, whose footer and unsubscribe text must be in the
 * user's own language. Lives elsewhere: the wording per language is in copy.ts.
 */

export const UPDATE_LOCALES = ['ka', 'en', 'de', 'fr', 'es', 'tr', 'az', 'hy', 'uk'] as const;
export type UpdateLocale = (typeof UPDATE_LOCALES)[number];

export function isUpdateLocale(value: unknown): value is UpdateLocale {
  return typeof value === 'string' && (UPDATE_LOCALES as readonly string[]).includes(value);
}

/** A stored or submitted language code → one of the nine locales; anything else (or null) is Georgian, the site default. */
export function resolveUpdateLocale(value: string | null | undefined): UpdateLocale {
  const code = (value ?? '').toLowerCase().split('-')[0];
  return isUpdateLocale(code) ? code : 'ka';
}

/** BCP-47 tag used to format the date line of a workshop mail. */
export const INTL_TAG: Record<UpdateLocale, string> = {
  ka: 'ka-GE',
  en: 'en-GB',
  de: 'de-DE',
  fr: 'fr-FR',
  es: 'es-ES',
  tr: 'tr-TR',
  az: 'az-AZ',
  hy: 'hy-AM',
  uk: 'uk-UA',
};
