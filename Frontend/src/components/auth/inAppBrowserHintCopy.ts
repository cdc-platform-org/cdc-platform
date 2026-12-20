// UI text for InAppBrowserHint, in all 9 site locales.
//
// Kept inline instead of in public/locales/<lang>/auth.json on purpose: the
// hint is rendered by GoogleSignInButton inside the globally mounted
// AuthModal (_app.tsx), and most pages do not load the `auth` namespace via
// serverSideTranslations, so next-i18next would show raw keys there. Same
// pattern as AuthModal's own dictionary — see utils/locale.ts.
export interface InAppBrowserHintCopy {
  hint: string;
  copyLink: string;
  linkCopied: string;
  copyManually: string;
}

export const IN_APP_BROWSER_HINT_COPY: Record<string, InAppBrowserHintCopy> = {
  ka: {
    hint: 'თუ Google-ით შესვლისას პაროლს გთხოვთ, გახსენით გვერდი Chrome ან Safari ბრაუზერში.',
    copyLink: 'ბმულის კოპირება',
    linkCopied: 'ბმული დაკოპირდა',
    copyManually: 'დააკოპირეთ ბმული ხელით:',
  },
  en: {
    hint: 'If Google asks for your password here, open this page in Chrome or Safari.',
    copyLink: 'Copy link',
    linkCopied: 'Link copied',
    copyManually: 'Copy this link manually:',
  },
  de: {
    hint: 'Wenn Google hier nach Ihrem Passwort fragt, öffnen Sie diese Seite in Chrome oder Safari.',
    copyLink: 'Link kopieren',
    linkCopied: 'Link kopiert',
    copyManually: 'Kopieren Sie diesen Link manuell:',
  },
  es: {
    hint: 'Si Google le pide la contraseña aquí, abra esta página en Chrome o Safari.',
    copyLink: 'Copiar enlace',
    linkCopied: 'Enlace copiado',
    copyManually: 'Copie este enlace manualmente:',
  },
  fr: {
    hint: 'Si Google vous demande votre mot de passe ici, ouvrez cette page dans Chrome ou Safari.',
    copyLink: 'Copier le lien',
    linkCopied: 'Lien copié',
    copyManually: 'Copiez ce lien manuellement :',
  },
  uk: {
    hint: 'Якщо Google просить тут пароль, відкрийте цю сторінку в Chrome або Safari.',
    copyLink: 'Копіювати посилання',
    linkCopied: 'Посилання скопійовано',
    copyManually: 'Скопіюйте це посилання вручну:',
  },
  tr: {
    hint: "Google burada şifrenizi isterse bu sayfayı Chrome veya Safari'de açın.",
    copyLink: 'Bağlantıyı kopyala',
    linkCopied: 'Bağlantı kopyalandı',
    copyManually: 'Bu bağlantıyı elle kopyalayın:',
  },
  hy: {
    hint: 'Եթե Google-ն այստեղ գաղտնաբառ է պահանջում, բացեք այս էջը Chrome կամ Safari դիտարկիչում։',
    copyLink: 'Պատճենել հղումը',
    linkCopied: 'Հղումը պատճենվեց',
    copyManually: 'Պատճենեք այս հղումը ձեռքով՝',
  },
  az: {
    hint: 'Google burada şifrənizi istəsə, bu səhifəni Chrome və ya Safari brauzerində açın.',
    copyLink: 'Linki kopyala',
    linkCopied: 'Link kopyalandı',
    copyManually: 'Bu linki əl ilə kopyalayın:',
  },
};

// Unknown locale → English, matching next-i18next.config.js's fallbackLng.
export function inAppBrowserHintCopy(locale: string | undefined): InAppBrowserHintCopy {
  return IN_APP_BROWSER_HINT_COPY[locale ?? ''] ?? IN_APP_BROWSER_HINT_COPY.en;
}
