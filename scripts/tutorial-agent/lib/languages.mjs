// The nine site languages: the Azure Neural voice and pacing each one is narrated with, and the subtitle font. The voices and pacing are the
// same as Backend/src/services/ai/speechVoices.ts (a test compares them, so the two cannot drift apart). The agent is plain JS and cannot import that file.
export const LANGUAGES = {
  ka: { name: 'Georgian', voice: 'ka-GE-EkaNeural', locale: 'ka-GE', rate: 0.96, pitch: '-1%', pauseMs: 420, font: 'Sylfaen' },
  en: { name: 'English', voice: 'en-US-AvaMultilingualNeural', fallbackVoice: 'en-US-JennyNeural', locale: 'en-US', rate: 0.95, pitch: '-2%', pauseMs: 380, font: 'Arial' },
  de: { name: 'German', voice: 'de-DE-SeraphinaMultilingualNeural', fallbackVoice: 'de-DE-KatjaNeural', locale: 'de-DE', rate: 0.96, pitch: '-1%', pauseMs: 400, font: 'Arial' },
  es: { name: 'Spanish', voice: 'es-ES-ElviraNeural', locale: 'es-ES', rate: 0.96, pitch: '-1%', pauseMs: 400, font: 'Arial' },
  fr: { name: 'French', voice: 'fr-FR-VivienneMultilingualNeural', fallbackVoice: 'fr-FR-DeniseNeural', locale: 'fr-FR', rate: 0.96, pitch: '-1%', pauseMs: 400, font: 'Arial' },
  uk: { name: 'Ukrainian', voice: 'uk-UA-PolinaNeural', locale: 'uk-UA', rate: 0.96, pitch: '-1%', pauseMs: 410, font: 'Arial' },
  tr: { name: 'Turkish', voice: 'tr-TR-EmelNeural', locale: 'tr-TR', rate: 0.96, pitch: '-1%', pauseMs: 400, font: 'Arial' },
  hy: { name: 'Armenian', voice: 'hy-AM-AnahitNeural', locale: 'hy-AM', rate: 0.96, pitch: '-1%', pauseMs: 420, font: 'Sylfaen' },
  az: { name: 'Azerbaijani', voice: 'az-AZ-BanuNeural', locale: 'az-AZ', rate: 0.96, pitch: '-1%', pauseMs: 410, font: 'Arial' },
};
export const LANGUAGE_CODES = Object.keys(LANGUAGES);

/** "ka,de" -> ['ka','de']; "all" -> every language; anything unknown is an error, never silently skipped. */
export function parseLanguages(value = 'en') {
  const codes = value === 'all' ? LANGUAGE_CODES : value.split(',').map((c) => c.trim()).filter(Boolean);
  const bad = codes.filter((c) => !LANGUAGES[c]);
  if (!codes.length || bad.length) throw new Error(`--lang must be ${LANGUAGE_CODES.join(', ')}, a comma list, or "all" (got "${value}").`);
  return [...new Set(codes)];
}

/** The site locale the recording is made in: the language itself when the tool's selectors work in it (config "uiLocales"), else English. */
export const uiLocaleFor = (tool, lang) => (tool.uiLocales?.includes(lang) ? lang : 'en');

/** Same-site navigate paths in a storyboard follow the recording's UI locale ("/en/tools/x" -> "/ka/tools/x"), and a fill types its
 *  "values" text for that locale when it has one (a Georgian goal in the Georgian UI). */
export function localizeSteps(steps, uiLocale) {
  return steps.map((step) => ({
    ...step,
    actions: step.actions.map((a) => {
      if (a.type === 'navigate') return { ...a, url: a.url.replace(/^\/[a-z]{2}(?=\/|$)/, `/${uiLocale}`) };
      if (a.type === 'fill' && typeof a.values?.[uiLocale] === 'string') return { ...a, value: a.values[uiLocale] };
      return a;
    }),
  }));
}
