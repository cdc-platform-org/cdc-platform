/**
 * Vocal Booth logic that needs no browser: the recorder worklet's core (which frame the first sample belongs to), the
 * latency maths, and the effect settings. The microphone flow in a real browser is in audio-studio-booth.spec.ts.
 */
import { expect, test } from '@playwright/test';
import { compressorSettings } from '../../src/components/audioStudio/booth/effects';
import { estimateLatencyMs, measureLoopbackMs, takeStartOnTimeline } from '../../src/components/audioStudio/booth/latency';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { RecorderCore } = require('../../public/audio-worklets/recorder.worklet.js');

test.describe('recorder worklet core', () => {
  const quantum = (start: number) => Float32Array.from({ length: 128 }, (_, i) => (start + i) / 10000);

  test('captures from the start frame on and reports which frame the first sample is', () => {
    const core = new RecorderCore();
    core.start(300);
    for (let frame = 0; frame < 1024; frame += 128) core.process(quantum(frame), frame);
    core.stop();
    expect(core.firstFrame).toBe(300);
    const all = core.chunks.flatMap((c: { samples: Float32Array }) => Array.from(c.samples));
    expect(all.length).toBe(1024 - 300);
    expect(all[0]).toBeCloseTo(300 / 10000, 6);
    expect(all[all.length - 1]).toBeCloseTo(1023 / 10000, 6);
  });

  test('a start frame already in the past starts at the current frame', () => {
    const core = new RecorderCore();
    core.start(100);
    core.process(quantum(512), 512);
    core.stop();
    expect(core.firstFrame).toBe(512);
  });

  test('emits full chunks while recording and a final partial chunk on stop', () => {
    const core = new RecorderCore();
    core.start(0);
    for (let frame = 0; frame < 128 * 20; frame += 128) core.process(quantum(frame), frame);
    expect(core.chunks.length).toBe(1); // 2048 frames = one full chunk
    expect(core.chunks[0].samples.length).toBe(2048);
    core.stop();
    expect(core.chunks.length).toBe(2);
    expect(core.chunks[1].samples.length).toBe(128 * 20 - 2048);
    expect(core.chunks[1].offset).toBe(2048);
  });

  test('ignores audio when not started', () => {
    const core = new RecorderCore();
    core.process(quantum(0), 0);
    expect(core.chunks.length).toBe(0);
    expect(core.firstFrame).toBe(-1);
  });
});

test.describe('latency maths', () => {
  test('estimates from what the browser reports, with sane fallbacks', () => {
    expect(estimateLatencyMs({ baseLatency: 0.01, outputLatency: 0.03, inputLatency: 0.02 })).toBe(50);
    expect(estimateLatencyMs({ baseLatency: 0.01 })).toBe(50); // 10 + 20 output, 20 input
    expect(estimateLatencyMs({})).toBe(50);
    expect(estimateLatencyMs({ outputLatency: 5, inputLatency: 5 })).toBe(600); // capped
  });

  test('a take is placed earlier by the compensation', () => {
    // Playback from 12 s was scheduled for context time 2.0 s; the first sample arrived at 2.25 s; 70 ms round trip.
    expect(takeStartOnTimeline(12, 2.0, 2.25, 70)).toBeCloseTo(12.18, 6);
    expect(takeStartOnTimeline(0, 1, 1, 0)).toBe(0);
    expect(takeStartOnTimeline(0, 1, 1, 40)).toBeCloseTo(-0.04, 6);
  });

  test('measures the delay of loop-back clicks', () => {
    const rate = 48000;
    const clicks = [0.3, 0.8, 1.3, 1.8];
    const recording = new Float32Array(rate * 2.8);
    for (const t of clicks) for (let i = 0; i < 400; i += 1) recording[Math.floor((t + 0.085) * rate) + i] = Math.sin(i / 3) * 0.5;
    const ms = measureLoopbackMs(recording, rate, clicks);
    expect(ms).not.toBeNull();
    expect(Math.abs((ms as number) - 85)).toBeLessThanOrEqual(2);
  });

  test('returns null when the microphone did not hear the clicks', () => {
    expect(measureLoopbackMs(new Float32Array(48000 * 3), 48000, [0.3, 0.8, 1.3, 1.8])).toBeNull();
    const noise = Float32Array.from({ length: 48000 * 3 }, () => (Math.random() - 0.5) * 0.002);
    expect(measureLoopbackMs(noise, 48000, [0.3, 0.8, 1.3, 1.8])).toBeNull();
  });
});

test('compressor amount makes the compressor firmer', () => {
  const gentle = compressorSettings(0);
  const firm = compressorSettings(1);
  expect(firm.threshold).toBeLessThan(gentle.threshold);
  expect(firm.ratio).toBeGreaterThan(gentle.ratio);
  expect(firm.makeupDb).toBeGreaterThan(gentle.makeupDb);
  expect(compressorSettings(5)).toEqual(firm); // clamped
});
