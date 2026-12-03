/**
 * Feature flags compiled into the extension. Google Docs/Sheets support is prepared but off:
 * turning it on also needs "https://docs.google.com/*" granted (it is only an optional host
 * permission in the manifest) and Google-specific selectors in the lessons.
 */
export const FLAGS = {
  googleDocs: false,
} as const;
