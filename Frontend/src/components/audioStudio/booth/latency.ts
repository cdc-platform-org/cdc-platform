/**
 * Latency maths of the Vocal Booth (pure functions, unit-tested in Node). A singer hears the backing track a moment late
 * (output latency) and the microphone delivers the voice a moment late (input latency), so a recording made along with
 * the backing lands that much too late on the timeline. The take is therefore placed that much EARLIER.
 *   round trip = output latency + input latency (+ the user's own fine-tune)
 * The best number is measured with a loop-back (clicks out of the speakers, recorded by the microphone); otherwise it is
 * estimated from what the browser reports. Not here: recording (recorder.ts), the mix (boothMix.ts).
 */

export const LATENCY_LIMITS = { maxMs: 600, offsetMinMs: -150, offsetMaxMs: 300 } as const;

/** What the browser reports, all in seconds and all optional (Safari and Firefox report less than Chrome). */
export interface LatencyReport {
  baseLatency?: number;
  outputLatency?: number;
  inputLatency?: number;
}

/** Estimated round-trip latency in milliseconds. Unknown parts fall back to typical desktop values. */
export function estimateLatencyMs(report: LatencyReport): number {
  const output = report.outputLatency && report.outputLatency > 0 ? report.outputLatency : (report.baseLatency ?? 0.01) + 0.02;
  const input = report.inputLatency && report.inputLatency > 0 ? report.inputLatency : 0.02;
  return Math.min(LATENCY_LIMITS.maxMs, Math.round((output + input) * 1000));
}

/**
 * Where a recording starts on the backing timeline (seconds).
 * `playOffset` is the timeline position the backing started from, `playCtxTime` the context time that was scheduled for it,
 * `firstFrameTime` the context time of the first recorded sample, and `compensationMs` the round trip to take off.
 */
export function takeStartOnTimeline(playOffset: number, playCtxTime: number, firstFrameTime: number, compensationMs: number): number {
  return playOffset + (firstFrameTime - playCtxTime) - compensationMs / 1000;
}

/**
 * Round-trip latency from a loop-back recording: the recording holds the clicks that were played at `clickTimes`
 * (seconds from the start of the recording). Each click is searched for in the 600 ms after its scheduled time; the
 * median delay is returned in ms, or null when too few clicks were heard (the microphone cannot hear the speakers).
 */
export function measureLoopbackMs(samples: Float32Array, sampleRate: number, clickTimes: number[]): number | null {
  const delays: number[] = [];
  const window = Math.floor(0.6 * sampleRate);
  for (const time of clickTimes) {
    const from = Math.floor(time * sampleRate);
    if (from >= samples.length) continue;
    const end = Math.min(samples.length, from + window);
    let peak = 0;
    for (let i = from; i < end; i += 1) peak = Math.max(peak, Math.abs(samples[i]));
    // A click that is not clearly louder than the room is not counted.
    if (peak < 0.02) continue;
    for (let i = from; i < end; i += 1) {
      if (Math.abs(samples[i]) >= peak * 0.5) { delays.push(((i - from) / sampleRate) * 1000); break; }
    }
  }
  if (delays.length < Math.max(2, Math.ceil(clickTimes.length / 2))) return null;
  delays.sort((a, b) => a - b);
  const mid = Math.floor(delays.length / 2);
  const median = delays.length % 2 ? delays[mid] : (delays[mid - 1] + delays[mid]) / 2;
  return Math.min(LATENCY_LIMITS.maxMs, Math.round(median));
}
