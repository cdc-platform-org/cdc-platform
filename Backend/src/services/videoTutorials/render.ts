/**
 * Renders ONE tutorial video (one language) from its plan: 1920x1080 slides (slideSvg.ts), a picture per spoken caption line, the voice-over (lessonNarration.ts: Georgian always
 * Gemini TTS; other languages Azure Speech, Edge voice as fallback), an .srt with the exact caption timing.
 * Captions are burned in (unless `burnCaptions` is false: lesson videos, whose player draws them) by drawing them into the slide picture (sharp/SVG, same Georgian-capable font as lesson videos), so the
 * ffmpeg build needs no subtitle filter. captionSpeech.ts speaks the lines (Gemini: several per request) and says when each one starts.
 * Orchestration, queue and storage: jobs.ts.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import type { VoiceReport } from '../learning/lessonNarration';
import type { NarrationVoiceId } from '../ai/geminiTtsVoices';
import { MASTERING, ffmpeg } from '../learning/lessonVideoRender';
import { speakSlide } from './captionSpeech';
import { TutorialLanguage, TutorialPlan, SlideTiming } from './plan';
import { formatSrt, splitCaptions } from './script';
import { CAPTION_GAP_SECONDS } from '../learning/lessonBlueprint';
import { frameSvg } from './slideSvg';

const FPS = 25;
const GAP_SECONDS = CAPTION_GAP_SECONDS; // breath after each spoken block (one caption, or several that Gemini spoke together)
const END_SECONDS = 2.5; // the music rings out under a still last slide
export const MAX_CAPTIONS = 60;
/** A full lesson video (15-20 min, about 110-character caption lines) has well over 60 lines; only lesson renders may use this. */
export const MAX_LESSON_CAPTIONS = 320;

export interface MusicInput { file: string; volume: number }
export interface RenderResult { seconds: number; srt: string; /** Every caption line in order, with its measured time. */ cues: { start: number; end: number; text: string }[]; timings: SlideTiming[]; voice?: VoiceReport }
export type Progress = (done: number, total: number) => void;

/**
 * The audio filter graph: the mastered voice (input 1) with optional music (input 2) beneath it. The music loops (-stream_loop on
 * the input), fades in and out, and is ducked by the voice (sidechain) so words stay crisp; the mix is capped by a limiter.
 */
export function audioGraph(totalSeconds: number, music: { volume: number } | null): string {
  const t = totalSeconds.toFixed(2);
  const voice = `[1:a]${MASTERING},aresample=48000,apad,atrim=0:${t}`;
  if (!music) return `${voice},alimiter=limit=0.97[a]`;
  const volume = Math.min(1, Math.max(0, music.volume)).toFixed(3);
  const fadeOutAt = Math.max(0, totalSeconds - 2.5).toFixed(2);
  return [
    `${voice},asplit[v1][v2]`,
    `[2:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${t},volume=${volume},afade=t=in:st=0:d=1.5,afade=t=out:st=${fadeOutAt}:d=2.5[m]`,
    `[v1]aformat=channel_layouts=stereo[vs]`,
    `[v2]aformat=channel_layouts=stereo[vk]`,
    `[m][vk]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=400[md]`,
    `[vs][md]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.97[a]`,
  ].join(';');
}

/** Caption lines of every slide, in order; also used by the route to reject a plan that would be too long before queueing. */
export const slideCaptions = (plan: TutorialPlan) => plan.slides.map((s) => splitCaptions(s.narration));

export async function renderTutorialVideo(params: {
  plan: TutorialPlan;
  language: TutorialLanguage;
  music: MusicInput | null;
  outMp4: string;
  /** Where to copy the first frame (the title slide) as a PNG cover/thumbnail; skipped when omitted. */
  outCover?: string;
  onProgress?: Progress;
  /** Speak with this Gemini TTS voice (lesson videos) instead of the language's default voice (Georgian: Gemini TTS Aoede; others: Azure Neural). */
  voice?: NarrationVoiceId;
  /** Caption-line limit; tool walkthroughs keep MAX_CAPTIONS, lesson videos pass MAX_LESSON_CAPTIONS. */
  maxCaptions?: number;
  /** False: the picture has no captions, the caller stores `cues` for the player instead. */
  burnCaptions?: boolean;
}): Promise<RenderResult> {
  const perSlide = slideCaptions(params.plan);
  const count = perSlide.reduce((n, c) => n + c.length, 0);
  const empty = perSlide.findIndex((c) => !c.length);
  if (empty >= 0) throw new Error(`Slide ${empty + 1} has no narration.`);
  const maxCaptions = params.maxCaptions ?? MAX_CAPTIONS;
  if (count > maxCaptions) throw new Error(`The script is too long: ${count} caption lines (max ${maxCaptions}). Shorten it.`);

  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cdc-tutorial-'));
  const at = (name: string) => path.join(dir, name);
  const lines = (files: string[], durations?: number[]) =>
    files.map((f, i) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'${durations ? `\nduration ${durations[i].toFixed(3)}` : ''}`).join('\n');
  try {
    const cues: { start: number; end: number; text: string }[] = [];
    const durations: number[] = [];
    const voices: string[] = [];
    const images: string[] = [];
    const timings: SlideTiming[] = [];
    let cursor = 0;
    const voiceReport: { current?: VoiceReport } = {};
    let n = 0;
    let voiceFiles = 0;
    const nextFile = () => at(`v${voiceFiles++}.mp3`);
    for (let s = 0; s < perSlide.length; s++) {
      const slideStart = cursor;
      params.onProgress?.(n, count);
      let c = 0;
      for (const block of await speakSlide(perSlide[s], { language: params.language, voice: params.voice, report: voiceReport, nextFile })) {
        // Whole frames, so picture and voice stay in step over many captions.
        const seconds = Math.ceil((block.seconds + GAP_SECONDS) * FPS) / FPS;
        const wav = `${block.file}.wav`;
        await ffmpeg('voice', ['-i', block.file, '-af', 'apad', '-t', seconds.toFixed(3), '-ar', '48000', '-ac', '1', wav]);
        voices.push(wav);
        const starts = block.starts.map((start) => Math.round(start * FPS) / FPS);
        for (const [i, caption] of block.captions.entries()) {
          params.onProgress?.(n, count);
          const svg = frameSvg({ slide: params.plan.slides[s], caption, captionIndex: c, captionCount: perSlide[s].length, slideIndex: s, slideCount: perSlide.length, language: params.language, burnCaption: params.burnCaptions ?? true });
          await sharp(Buffer.from(svg)).png().toFile(at(`s${n}.png`));
          cues.push({ start: cursor + starts[i], end: cursor + (starts[i + 1] ?? block.seconds), text: caption });
          durations.push((starts[i + 1] ?? seconds) - starts[i]);
          images.push(at(`s${n}.png`));
          c++;
          n++;
        }
        cursor += seconds;
      }
      timings.push({ start: slideStart, end: cursor });
    }
    durations[durations.length - 1] += END_SECONDS;
    const total = cursor + END_SECONDS;

    await fs.promises.writeFile(at('voices.txt'), lines(voices), 'utf8');
    await ffmpeg('voice track', ['-f', 'concat', '-safe', '0', '-i', at('voices.txt'), '-c', 'copy', at('voice.wav')]);
    // The concat demuxer ignores the duration of the last entry unless the file is listed once more.
    await fs.promises.writeFile(at('images.txt'), `${lines(images, durations)}\nfile '${images[images.length - 1].replace(/\\/g, '/')}'`, 'utf8');

    const musicArgs = params.music ? ['-stream_loop', '-1', '-i', params.music.file] : [];
    await ffmpeg(
      'final mix',
      [
        '-f', 'concat', '-safe', '0', '-i', at('images.txt'),
        '-i', at('voice.wav'),
        ...musicArgs,
        '-filter_complex', `[0:v]fps=${FPS},format=yuv420p[v];${audioGraph(total, params.music)}`,
        '-map', '[v]', '-map', '[a]',
        '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '22', '-tune', 'stillimage',
        '-c:a', 'aac', '-b:a', '160k',
        '-t', total.toFixed(2),
        '-movflags', '+faststart',
        params.outMp4,
      ],
      Math.max(10 * 60_000, total * 6000)
    );
    if (params.outCover) await fs.promises.copyFile(images[0], params.outCover);
    params.onProgress?.(count, count);
    return { seconds: Math.round(total), srt: formatSrt(cues), cues, timings, voice: voiceReport.current };
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}
