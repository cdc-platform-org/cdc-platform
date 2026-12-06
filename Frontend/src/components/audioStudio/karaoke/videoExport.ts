/**
 * Renders the karaoke screen to an MP4 file in the browser: every video frame is drawn with render.ts on a canvas and encoded
 * by the browser's own encoders (WebCodecs, through Mediabunny), together with the backing track as AAC (or Opus) audio.
 * Nothing is uploaded. H.264 + AAC is used when the browser can encode it (plays everywhere); otherwise VP9 / AV1 / Opus, which
 * every current browser still plays. A browser with no usable encoder (very old, or Firefox without WebCodecs) gets a
 * VideoUnsupportedError the screen turns into a clear message instead of a broken file.
 * Not here: the drawing (render.ts), the lyrics (lyrics/), mixing the backing audio (stems/mixRender.ts).
 */
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec } from 'mediabunny';
import type { Lyrics } from '../lyrics/model';
import { drawKaraokeFrame, type KaraokeTheme, DEFAULT_THEME } from './render';
import type { ChordLabels } from './chordLabel';

export type VideoShape = 'landscape' | 'portrait';

/** 720p keeps files small and encodes fast on a phone; 9:16 is for Reels / Shorts / TikTok. */
export const VIDEO_SIZES: Record<VideoShape, { width: number; height: number }> = {
  landscape: { width: 1280, height: 720 },
  portrait: { width: 720, height: 1280 },
};
export const VIDEO_FPS = 30;

export class VideoUnsupportedError extends Error {
  constructor(readonly part: 'video' | 'audio') {
    super(part === 'video' ? 'This browser cannot encode video.' : 'This browser cannot encode the audio of a video.');
    this.name = 'VideoUnsupportedError';
  }
}

export interface KaraokeVideoOptions {
  lyrics: Lyrics;
  /** The backing track as it should be heard (already at the wanted key and speed). */
  audio: AudioBuffer;
  /** The stem mixer's current speed: the screen's clock runs on the original song's time = video time x speed. */
  speed: number;
  title: string;
  shape: VideoShape;
  /** Chord names for a moment of the original song, or null for none. */
  chordsAt?: ((songTime: number) => ChordLabels) | null;
  theme?: KaraokeTheme;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export interface KaraokeVideo {
  data: ArrayBuffer;
  mime: 'video/mp4';
  extension: 'mp4';
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Video export cancelled', 'AbortError');
}

const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function exportKaraokeVideo(options: KaraokeVideoOptions): Promise<KaraokeVideo> {
  const { lyrics, audio, speed, title, shape, signal } = options;
  const { width, height } = VIDEO_SIZES[shape];
  const format = new Mp4OutputFormat({ fastStart: 'in-memory' });
  const videoCodec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'].filter((c) => format.getSupportedVideoCodecs().includes(c as never)) as never[], { width, height, bitrate: QUALITY_HIGH });
  if (!videoCodec) throw new VideoUnsupportedError('video');
  const audioCodec = await getFirstEncodableAudioCodec(['aac', 'opus'].filter((c) => format.getSupportedAudioCodecs().includes(c as never)) as never[], { numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate, bitrate: QUALITY_HIGH });
  if (!audioCodec) throw new VideoUnsupportedError('audio');

  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new VideoUnsupportedError('video');

  const output = new Output({ format, target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: videoCodec, bitrate: QUALITY_HIGH });
  output.addVideoTrack(video, { frameRate: VIDEO_FPS });
  const sound = new AudioBufferSource({ codec: audioCodec, bitrate: QUALITY_HIGH });
  output.addAudioTrack(sound);

  try {
    await output.start();
    await sound.add(audio);
    sound.close();
    const frames = Math.max(1, Math.ceil(audio.duration * VIDEO_FPS));
    const theme = options.theme ?? DEFAULT_THEME;
    for (let i = 0; i < frames; i += 1) {
      throwIfAborted(signal);
      const songTime = (i / VIDEO_FPS) * speed;
      drawKaraokeFrame(ctx, width, height, { lyrics, songTime, title, chord: options.chordsAt ? options.chordsAt(songTime) : null }, theme);
      await video.add(i / VIDEO_FPS, 1 / VIDEO_FPS);
      if (i % 15 === 0) {
        options.onProgress?.(i / frames);
        await nextTick(); // let the page paint the progress bar and answer Cancel
      }
    }
    video.close();
    await output.finalize();
  } catch (err) {
    await output.cancel().catch(() => undefined);
    throw err;
  }
  options.onProgress?.(1);
  const buffer = (output.target as BufferTarget).buffer;
  if (!buffer) throw new VideoUnsupportedError('video');
  return { data: buffer, mime: 'video/mp4', extension: 'mp4' };
}
