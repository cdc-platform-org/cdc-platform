/**
 * The platform's premium Azure Neural voice for each of the 9 site locales, with the pacing used for presenter-style
 * narration (video tutorials, lesson videos). The HTTP call lives in azureSpeechService.ts, SSML building in speechSsml.ts.
 */

export type SiteLocale = 'ka' | 'en' | 'de' | 'es' | 'fr' | 'uk' | 'tr' | 'hy' | 'az';

export interface NarrationVoice {
  voice: string;
  /** Tried once if Azure rejects `voice` (e.g. a multilingual voice not enabled in the resource's region). */
  fallbackVoice?: string;
  locale: string;
  speed: number;
  pitch: string;
  sentencePauseMs: number;
}

// A touch slower and slightly lower than the default: a warm presenter explaining, not a reader getting through text.
export const NARRATION_VOICES: Record<SiteLocale, NarrationVoice> = {
  ka: { voice: 'ka-GE-EkaNeural', locale: 'ka-GE', speed: 0.96, pitch: '-1%', sentencePauseMs: 420 },
  en: { voice: 'en-US-AvaMultilingualNeural', fallbackVoice: 'en-US-JennyNeural', locale: 'en-US', speed: 0.95, pitch: '-2%', sentencePauseMs: 380 },
  de: { voice: 'de-DE-SeraphinaMultilingualNeural', fallbackVoice: 'de-DE-KatjaNeural', locale: 'de-DE', speed: 0.96, pitch: '-1%', sentencePauseMs: 400 },
  es: { voice: 'es-ES-ElviraNeural', locale: 'es-ES', speed: 0.96, pitch: '-1%', sentencePauseMs: 400 },
  fr: { voice: 'fr-FR-VivienneMultilingualNeural', fallbackVoice: 'fr-FR-DeniseNeural', locale: 'fr-FR', speed: 0.96, pitch: '-1%', sentencePauseMs: 400 },
  uk: { voice: 'uk-UA-PolinaNeural', locale: 'uk-UA', speed: 0.96, pitch: '-1%', sentencePauseMs: 410 },
  tr: { voice: 'tr-TR-EmelNeural', locale: 'tr-TR', speed: 0.96, pitch: '-1%', sentencePauseMs: 400 },
  hy: { voice: 'hy-AM-AnahitNeural', locale: 'hy-AM', speed: 0.96, pitch: '-1%', sentencePauseMs: 420 },
  az: { voice: 'az-AZ-BanuNeural', locale: 'az-AZ', speed: 0.96, pitch: '-1%', sentencePauseMs: 410 },
};

export const SITE_LOCALES = Object.keys(NARRATION_VOICES) as SiteLocale[];
