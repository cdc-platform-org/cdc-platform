/**
 * The 9 languages a certificate can be printed in: the platform's locales (Frontend/next-i18next.config.js).
 * Exports: CERT_LANGS, CertLocale. Kept in its own file so schemas can import it without pulling in the PDF code.
 */
export const CERT_LANGS = ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'] as const;
export type CertLocale = (typeof CERT_LANGS)[number];
