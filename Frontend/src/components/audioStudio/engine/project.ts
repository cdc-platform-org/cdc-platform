/**
 * Edit list (EDL) operations and the undo/redo history. The source audio is never modified: an edit only changes the
 * list of kept frame ranges, so undo is O(1) and costs no memory for audio copies. "Working" frames/seconds are
 * positions on the edited timeline (all kept segments joined). Not here: playback / rendering.
 */
import type { ProjectState, Segment } from './types';

export function segmentsLength(segments: Segment[]): number {
  return segments.reduce((sum, s) => sum + (s.end - s.start), 0);
}

/** The kept part of the working timeline between `from` and `to` (frames), as segments of the source. */
export function sliceSegments(segments: Segment[], from: number, to: number): Segment[] {
  const out: Segment[] = [];
  let pos = 0;
  for (const seg of segments) {
    const len = seg.end - seg.start;
    const a = Math.max(from, pos);
    const b = Math.min(to, pos + len);
    if (b > a) out.push({ start: seg.start + (a - pos), end: seg.start + (b - pos) });
    pos += len;
  }
  return out;
}

/** Remove [from, to) of the working timeline (Cut / Delete). */
export function cutSegments(segments: Segment[], from: number, to: number): Segment[] {
  const total = segmentsLength(segments);
  return [...sliceSegments(segments, 0, from), ...sliceSegments(segments, to, total)];
}

/** Joins neighbouring ranges that are contiguous in the source, so cut + undo patterns do not fragment the list. */
export function mergeSegments(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const seg of segments) {
    if (seg.end <= seg.start) continue;
    const last = out[out.length - 1];
    if (last && last.end === seg.start) last.end = seg.end;
    else out.push({ ...seg });
  }
  return out;
}

/** Channel arrays of the edited timeline. A single full-range segment returns the source itself (no copy). */
export function buildWorkingChannels(source: Float32Array[], segments: Segment[]): Float32Array[] {
  const sourceLength = source[0]?.length ?? 0;
  if (segments.length === 1 && segments[0].start === 0 && segments[0].end === sourceLength) return source;
  const total = segmentsLength(segments);
  return source.map((channel) => {
    const out = new Float32Array(total);
    let at = 0;
    for (const seg of segments) {
      out.set(channel.subarray(seg.start, seg.end), at);
      at += seg.end - seg.start;
    }
    return out;
  });
}

/** The stretch node and the stereo chain want two arrays; a mono source is sent to both ears (same array, no copy). */
export function toStereo(channels: Float32Array[]): Float32Array[] {
  return channels.length >= 2 ? [channels[0], channels[1]] : [channels[0], channels[0]];
}

/** One AudioBuffer holding a copy of `channels` (browser only: AudioBuffer does not exist in Node). */
export function toAudioBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const buffer = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate });
  channels.forEach((data, c) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, c));
  return buffer;
}

const MAX_HISTORY = 100;

/** Linear history of immutable project states. `push` drops the redo branch, as every editor does. */
export class History {
  private stack: ProjectState[];
  private index = 0;

  constructor(initial: ProjectState) {
    this.stack = [initial];
  }

  get current(): ProjectState { return this.stack[this.index]; }
  get canUndo(): boolean { return this.index > 0; }
  get canRedo(): boolean { return this.index < this.stack.length - 1; }

  push(state: ProjectState): void {
    this.stack = this.stack.slice(0, this.index + 1);
    this.stack.push(state);
    if (this.stack.length > MAX_HISTORY) this.stack.shift();
    this.index = this.stack.length - 1;
  }

  /** Replaces the current state without making a new undo step (slider drags, repeated tweaks of one setting). */
  replace(state: ProjectState): void {
    this.stack[this.index] = state;
  }

  undo(): ProjectState { if (this.canUndo) this.index -= 1; return this.current; }
  redo(): ProjectState { if (this.canRedo) this.index += 1; return this.current; }
}
