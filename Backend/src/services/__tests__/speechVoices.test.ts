import { NARRATION_VOICES, SITE_LOCALES } from '../ai/speechVoices';
import { buildSsml } from '../ai/speechSsml';

describe('speechVoices', () => {
  it('maps all 9 site locales to the agreed premium neural voices', () => {
    expect(SITE_LOCALES.sort()).toEqual(['az', 'de', 'en', 'es', 'fr', 'hy', 'ka', 'tr', 'uk']);
    expect(NARRATION_VOICES.ka.voice).toBe('ka-GE-EkaNeural');
    expect(NARRATION_VOICES.en).toMatchObject({ voice: 'en-US-AvaMultilingualNeural', fallbackVoice: 'en-US-JennyNeural' });
    expect(NARRATION_VOICES.de).toMatchObject({ voice: 'de-DE-SeraphinaMultilingualNeural', fallbackVoice: 'de-DE-KatjaNeural' });
    expect(NARRATION_VOICES.fr).toMatchObject({ voice: 'fr-FR-VivienneMultilingualNeural', fallbackVoice: 'fr-FR-DeniseNeural' });
  });

  it('keeps every voice consistent with its locale and builds SSML with sentence pauses', () => {
    for (const [lang, v] of Object.entries(NARRATION_VOICES)) {
      expect(v.voice.startsWith(v.locale)).toBe(true);
      expect(v.fallbackVoice ? v.fallbackVoice.startsWith(v.locale) : true).toBe(true);
      const ssml = buildSsml({ text: 'One. Two.', voiceShortName: v.voice, locale: v.locale, speed: v.speed, pitch: v.pitch, sentencePauseMs: v.sentencePauseMs });
      expect(ssml).toContain(`<voice name="${v.voice}">`);
      expect(ssml).toContain(`<break time="${v.sentencePauseMs}ms"/>`);
      expect(lang.length).toBe(2);
    }
  });
});
