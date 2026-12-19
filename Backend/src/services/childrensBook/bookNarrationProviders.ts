/**
 * Service (children's book generation): page narration providers.
 * Georgian books are narrated by Gemini TTS only (owner rule 2026-12-19, GeminiBookNarrationProvider), English books by Azure Speech;
 * a missing provider is a clear 501, never the other provider. The Gemini calls live in services/ai/geminiSpeech.ts.
 * Exports: AzureBookNarrationOptions, AzureBookNarrationProvider, GeminiBookNarrationProvider, UnconfiguredBookNarrationProvider,
 * getBookNarrationProvider.
 */
import { AZURE_SPEECH_VOICE, AZURE_SPEECH_VOICE_EN } from '../../utils/env';
import { isBookAiMocked } from './bookMockConfig';
import { AzureSpeechError, isTtsConfigured, synthesizeSpeech } from '../ai/azureSpeechService';
import { isGeminiTtsConfigured } from '../ai/geminiTtsService';
import { geminiSpeechWav, transcodeWav } from '../ai/geminiSpeech';
import {
  BookNarrationProvider,
  MockBookNarrationProvider,
  NarrationGenerationInput,
  NarrationGenerationResult,
  buildNarrationArtifactKey,
  narrationLanguageForBook,
} from './bookNarrationService';

// Slightly slower than conversational pace — a children's story read-aloud.
const BOOK_NARRATION_SPEED = 0.96;

// "ka-GE-EkaNeural" -> "ka-GE"
function localeOfVoice(voiceShortName: string): string {
  return voiceShortName.split('-').slice(0, 2).join('-');
}

export interface AzureBookNarrationOptions {
  voiceKa?: string;
  voiceEn?: string;
}

// Real narration through the existing Media Studio Azure Speech wrapper
// (azureSpeechService.ts). Output is that wrapper's MP3 (24kHz/96kbps mono),
// stored under a .mp3 key with audio/mpeg — the audio routes serve whatever
// mimeType the artifact row records, so no route change is needed for it.
export class AzureBookNarrationProvider implements BookNarrationProvider {
  private readonly voiceKa: string;
  private readonly voiceEn: string;

  constructor(options: AzureBookNarrationOptions = {}) {
    this.voiceKa = options.voiceKa ?? AZURE_SPEECH_VOICE;
    this.voiceEn = options.voiceEn ?? AZURE_SPEECH_VOICE_EN;
  }

  voiceFor(language: string): string {
    return narrationLanguageForBook(language) === 'KA' ? this.voiceKa : this.voiceEn;
  }

  async generatePageNarration(input: NarrationGenerationInput): Promise<NarrationGenerationResult> {
    const { language, text } = pageText(input);
    const voice = this.voiceFor(language);
    const buffer = await synthesizeSpeech({
      text,
      voiceShortName: voice,
      voiceLocale: localeOfVoice(voice),
      speed: BOOK_NARRATION_SPEED,
      narration: true,
    });
    return mp3Result(input, language, buffer);
  }
}

// Georgian pages: Gemini TTS (default voice, GEMINI_TTS_MODEL), turned into the same MP3 at the same storage key as the Azure narration,
// so the audio routes, the finished-book player and the animation renderer need no change. Long pages are split inside geminiSpeechWav.
export class GeminiBookNarrationProvider implements BookNarrationProvider {
  async generatePageNarration(input: NarrationGenerationInput): Promise<NarrationGenerationResult> {
    const { language, text } = pageText(input);
    const wav = await geminiSpeechWav({ text, blockKey: 'book' });
    return mp3Result(input, language, await transcodeWav(wav, { to: 'mp3', tempo: BOOK_NARRATION_SPEED }));
  }
}

function pageText(input: NarrationGenerationInput): { language: ReturnType<typeof narrationLanguageForBook>; text: string } {
  const text = (input.text ?? '').trim();
  if (!text) throw new AzureSpeechError(`Page ${input.pageNumber} has no story text to narrate.`, 400);
  return { language: narrationLanguageForBook(input.language), text };
}

function mp3Result(input: NarrationGenerationInput, language: ReturnType<typeof narrationLanguageForBook>, buffer: Buffer): NarrationGenerationResult {
  const artifactKey = buildNarrationArtifactKey({ bookProjectId: input.bookProjectId, pageNumber: input.pageNumber, revisionVersion: input.revisionVersion ?? 0 });
  return { buffer, mimeType: 'audio/mpeg', storageKey: `books/${input.bookProjectId}/narration/${artifactKey.replace(/:/g, '-')}.mp3`, language, artifactKey };
}

// Used in production when a provider isn't configured: lets the app boot and every non-audio route work, while the audio endpoints fail
// with a clear 501 instead of silently serving the mock tone (or, for Georgian, the Azure voice). AzureSpeechError so the existing
// route handlers answer it unchanged.
export class UnconfiguredBookNarrationProvider implements BookNarrationProvider {
  constructor(private readonly engine: 'azure' | 'gemini' = 'azure') {}

  async generatePageNarration(): Promise<NarrationGenerationResult> {
    throw new AzureSpeechError(
      this.engine === 'gemini'
        ? 'Georgian audio narration uses Gemini TTS only, and it is not configured (GEMINI_API_KEY missing).'
        : 'Audio narration is not available: Azure Speech is not configured (AZURE_SPEECH_KEY/AZURE_SPEECH_REGION missing).',
      501,
    );
  }
}

// Picks the provider per page language, so one book (always one language) never mixes engines.
class LanguageRoutedBookNarrationProvider implements BookNarrationProvider {
  async generatePageNarration(input: NarrationGenerationInput): Promise<NarrationGenerationResult> {
    if (narrationLanguageForBook(input.language) === 'KA') {
      return (isGeminiTtsConfigured() ? new GeminiBookNarrationProvider() : new UnconfiguredBookNarrationProvider('gemini')).generatePageNarration(input);
    }
    return (isTtsConfigured() ? new AzureBookNarrationProvider() : new UnconfiguredBookNarrationProvider('azure')).generatePageNarration(input);
  }
}

// Same mock/real rule as the rest of the book pipeline (bookMockConfig.ts):
// production is always real, other environments mock unless
// BOOK_FORCE_REAL_AI=true. Resolved per call so a misconfigured production
// deploy degrades to a 501 on the audio routes rather than failing at import.
export function getBookNarrationProvider(): BookNarrationProvider {
  if (isBookAiMocked()) return new MockBookNarrationProvider();
  return new LanguageRoutedBookNarrationProvider();
}
