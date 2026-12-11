/**
 * Turns slide specs into a narrated MP4: slides (lessonSlideSvg.ts, sharp), narration (MsEdgeTTS), ffmpeg.
 * Everything is async so a render never freezes the API process. What goes on the slides
 * lives in courseVideoGeneratorService.ts.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import sharp from 'sharp';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import ffmpegStatic from 'ffmpeg-static';
import { buildSlideSvg, escapeXml } from './lessonSlideSvg';

export type VideoLanguage = 'en' | 'ka';

const VOICES: Record<VideoLanguage, string> = {
  en: 'en-GB-SoniaNeural',
  ka: 'ka-GE-EkaNeural',
};

export interface SlideSpec {
  badge: string;
  heading: string;
  bullets: string[];
  narration: string;
  accent: string;
}

// The container sets FFMPEG_PATH to Debian's ffmpeg; locally the bundled static binary is used.
function runFfmpeg(args: string[]): Promise<{ failed: boolean; stderr: string }> {
  const bin = process.env.FFMPEG_PATH || ffmpegStatic;
  if (!bin) return Promise.reject(new Error('ffmpeg binary not found'));
  return new Promise((resolve) => {
    execFile(bin, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 10 * 60_000 }, (err, _stdout, stderr) => {
      resolve({ failed: Boolean(err), stderr: String(stderr || err?.message || '') });
    });
  });
}

async function synthesizeSpeech(text: string, language: VideoLanguage, outMp3: string): Promise<void> {
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(VOICES[language] || VOICES.en, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    // The library puts the text straight into SSML, so it must be escaped.
    const { audioStream } = tts.toStream(escapeXml(text));
    const chunks: Buffer[] = [];
    for await (const chunk of audioStream) chunks.push(chunk as Buffer);
    const audio = Buffer.concat(chunks);
    if (!audio.length) throw new Error(`Speech synthesis (${VOICES[language]}) returned no audio.`);
    await fs.promises.writeFile(outMp3, audio);
  } finally {
    tts.close();
  }
}

async function probeDurationSeconds(mediaFile: string): Promise<number> {
  // `ffmpeg -i` with no output exits non-zero but prints the duration.
  const { stderr } = await runFfmpeg(['-i', mediaFile]);
  const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return 5;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

async function renderSlidePng(
  courseTitle: string,
  slide: SlideSpec,
  index: number,
  total: number,
  language: VideoLanguage,
  outPng: string
): Promise<void> {
  const svg = buildSlideSvg({
    badge: slide.badge,
    heading: slide.heading,
    bullets: slide.bullets,
    accent: slide.accent,
    counter: `CDC Academy • ${index + 1} / ${total}`,
    footer: language === 'ka' ? `${courseTitle} • გახმოვანებულია AI ლექტორის მიერ` : `${courseTitle} • Narrated by Sonia (UK English)`,
  });
  await sharp(Buffer.from(svg)).png().toFile(outPng);
}

export async function renderSlidesToMp4(
  courseTitle: string,
  slides: SlideSpec[],
  language: VideoLanguage,
  outMp4: string
): Promise<number> {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cdc-course-vid-'));
  try {
    const segmentFiles: string[] = [];
    let totalSeconds = 0;

    for (let i = 0; i < slides.length; i++) {
      const png = path.join(tmpDir, `slide_${i}.png`);
      const mp3 = path.join(tmpDir, `audio_${i}.mp3`);
      const seg = path.join(tmpDir, `seg_${i}.mp4`);

      await renderSlidePng(courseTitle, slides[i], i, slides.length, language, png);
      await synthesizeSpeech(slides[i].narration, language, mp3);

      const dur = (await probeDurationSeconds(mp3)) + 0.8;
      totalSeconds += dur;

      const ff = await runFfmpeg([
        '-y',
        '-loop', '1',
        '-framerate', '25',
        '-i', png,
        '-i', mp3,
        '-t', dur.toFixed(2),
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', '22',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-ar', '44100',
        '-shortest',
        seg,
      ]);
      if (ff.failed) throw new Error(`ffmpeg segment failed: ${ff.stderr.slice(-300)}`);
      segmentFiles.push(seg);
    }

    const listTxt = path.join(tmpDir, 'concat.txt');
    await fs.promises.writeFile(listTxt, segmentFiles.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n'), 'utf8');

    const concat = await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', listTxt, '-c', 'copy', outMp4]);
    if (concat.failed) throw new Error(`ffmpeg concat failed: ${concat.stderr.slice(-300)}`);

    return Math.round(totalSeconds);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
}
