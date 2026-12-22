/**
 * Speaks the caption lines of one slide for render.ts. Gemini's daily quota counts requests, not characters, and a 10-20 minute lesson has
 * 100+ caption lines, so one request per line used up a 100-a-day quota with a single lesson: neighbouring lines are spoken in one request
 * (captionTiming.ts groups them and finds when each starts). Azure and Edge have no such quota and keep one request per line.
 */
import fs from 'fs';
import { GeminiTtsError } from '../ai/geminiTtsService';
import type { NarrationVoiceId } from '../ai/geminiTtsVoices';
import { charsPerMinute } from '../learning/lessonBlueprint';
import { VoiceReport, defaultEngineFor, synthesizeNarration } from '../learning/lessonNarration';
import { probeDurationSeconds } from '../learning/lessonVideoRender';
import { captionStarts, groupCaptions } from './captionTiming';
import type { TutorialLanguage } from './plan';

/** One audio file with the captions it speaks and when each starts in it (seconds, the first is 0). */
export interface SpokenBlock { file: string; seconds: number; captions: string[]; starts: number[] }

/**
 * Audio shorter than this share of the usual reading time lost part of the text (Pro sometimes stops early on longer text). Pro reads Georgian
 * at about 0.93 of that time; the room below it is for the other languages, whose pace is an estimate.
 */
const MIN_LENGTH_SHARE = 0.7;

export async function speakSlide(
  captions: string[],
  opts: { language: TutorialLanguage; voice?: NarrationVoiceId; report: { current?: VoiceReport }; nextFile: () => string },
): Promise<SpokenBlock[]> {
  // One cache key for every slide: a line that moves to another slide, or stands in two lessons, is not paid for again.
  const gemini = opts.voice ? { voice: opts.voice, blockKey: 'default' } : undefined;
  const speak = async (group: string[]): Promise<SpokenBlock> => {
    const file = opts.nextFile();
    const text = group.join(' ');
    await synthesizeNarration(text, opts.language, file, opts.report, gemini);
    const seconds = await probeDurationSeconds(file);
    if (group.length === 1) return { file, seconds, captions: group, starts: [0] };
    if (seconds < (text.length / charsPerMinute(opts.language)) * 60 * MIN_LENGTH_SHARE) {
      throw new GeminiTtsError(`Gemini TTS returned ${seconds.toFixed(1)} s of audio for ${text.length} characters.`, 503);
    }
    return { file, seconds, captions: group, starts: captionStarts(await fs.promises.readFile(file), group, seconds) };
  };

  const batched = !!opts.voice || defaultEngineFor(opts.language) === 'gemini';
  const blocks: SpokenBlock[] = [];
  for (const group of batched ? groupCaptions(captions) : captions.map((c) => [c])) {
    try {
      blocks.push(await speak(group));
    } catch (err) {
      // The models could not speak the longer text (503); short lines may still work. A used-up quota (429) or a bad request would not change.
      if (group.length === 1 || !(err instanceof GeminiTtsError) || err.status !== 503) throw err;
      console.warn(`[captionSpeech] ${group.length} captions could not be spoken together (${err.message}); speaking them one by one.`);
      for (const caption of group) blocks.push(await speak([caption]));
    }
  }
  return blocks;
}
