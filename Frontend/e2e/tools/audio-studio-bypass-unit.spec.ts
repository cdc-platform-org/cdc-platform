/**
 * Engine start-up guard and true-bypass rules, without a browser: the deadline that stops a stuck worklet from keeping the
 * studio "busy" for ever (initGuard.ts) and the rule that decides when the stretcher is skipped (bypass.ts). The same
 * behaviour in a real browser (a worklet that never starts, an exact identity export, the player's voices) is in
 * audio-studio-engine.spec.ts.
 */
import { expect, test } from '@playwright/test';
import { isIdentityTone, isNeutralParams } from '../../src/components/audioStudio/engine/bypass';
import {
  EngineStartError,
  STRETCH_INIT_TIMEOUT_MS,
  StretchUnavailableError,
  WORKLET_INIT_TIMEOUT_MS,
  guardInit,
  withDeadline,
} from '../../src/components/audioStudio/engine/initGuard';
import { DEFAULT_PARAMS, type EffectParams } from '../../src/components/audioStudio/engine/types';

const never = <T>() => new Promise<T>(() => undefined);
const settleLater = <T>(value: T, ms: number) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

test.describe('start-up deadline', () => {
  test('the stretch engine gets 10 seconds, the worklets too', () => {
    expect(STRETCH_INIT_TIMEOUT_MS).toBe(10_000);
    expect(WORKLET_INIT_TIMEOUT_MS).toBe(10_000);
  });

  test('a node that starts in time is returned as it is', async () => {
    const node = { disconnect: () => undefined };
    expect(await guardInit(async () => node, 200)).toBe(node);
  });

  test('a node that never starts becomes a "timeout" error after the deadline, not a hang', async () => {
    const began = Date.now();
    const error = await guardInit(() => never<{ disconnect: () => void }>(), 80).catch((err) => err);
    const waited = Date.now() - began;
    expect(error).toBeInstanceOf(StretchUnavailableError);
    expect((error as StretchUnavailableError).reason).toBe('timeout');
    expect(waited).toBeGreaterThanOrEqual(70);
    expect(waited).toBeLessThan(1000);
  });

  test('a start that fails right away is "failed" at once, without waiting for the deadline', async () => {
    const began = Date.now();
    const rejected = await guardInit(() => Promise.reject(new Error('no wasm')), 5000).catch((err) => err);
    expect((rejected as StretchUnavailableError).reason).toBe('failed');
    const threw = await guardInit(() => { throw new Error('no AudioWorklet'); }, 5000).catch((err) => err);
    expect(threw).toBeInstanceOf(StretchUnavailableError);
    expect((threw as StretchUnavailableError).reason).toBe('failed');
    expect(Date.now() - began).toBeLessThan(1000);
  });

  test('a node that arrives after the deadline is disconnected, once, and never reaches the caller', async () => {
    let disconnected = 0;
    const late = { disconnect: () => { disconnected += 1; } };
    const error = await guardInit(() => settleLater(late, 120), 40).catch((err) => err);
    expect(error).toBeInstanceOf(StretchUnavailableError);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(disconnected).toBe(1);
  });

  test('a node that arrives in time is not disconnected', async () => {
    let disconnected = 0;
    await guardInit(() => settleLater({ disconnect: () => { disconnected += 1; } }, 20), 500);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(disconnected).toBe(0);
  });

  test('the essential worklets fail with their own error, so the UI can tell "no engine" from "no pitch"', async () => {
    const error = await withDeadline(() => never<void>(), 50, (reason) => new EngineStartError(reason)).catch((err) => err);
    expect(error).toBeInstanceOf(EngineStartError);
    expect(error).not.toBeInstanceOf(StretchUnavailableError);
    expect((error as EngineStartError).reason).toBe('timeout');
  });
});

const withParams = (patch: Partial<EffectParams>): EffectParams => ({ ...DEFAULT_PARAMS, ...patch });

test.describe('true bypass rules', () => {
  test('only exactly 0 semitones and 1.0x skip the stretcher', () => {
    expect(isIdentityTone({ semitones: 0, speed: 1 })).toBe(true);
    expect(isIdentityTone({ semitones: 0.5, speed: 1 })).toBe(false);
    expect(isIdentityTone({ semitones: -12, speed: 1 })).toBe(false);
    expect(isIdentityTone({ semitones: 0, speed: 1.05 })).toBe(false);
    expect(isIdentityTone({ semitones: 0, speed: 0.5 })).toBe(false);
  });

  test('the default settings are neutral: the export hands the original on untouched', () => {
    expect(isNeutralParams(DEFAULT_PARAMS)).toBe(true);
    // The limiter only acts on peaks above its ceiling, so it does not make the settings non-neutral.
    expect(isNeutralParams(withParams({ limiter: false }))).toBe(true);
  });

  test('any audible setting breaks neutrality', () => {
    expect(isNeutralParams(withParams({ semitones: 1 }))).toBe(false);
    expect(isNeutralParams(withParams({ speed: 1.25 }))).toBe(false);
    expect(isNeutralParams(withParams({ vocalRemover: 'classic' }))).toBe(false);
    expect(isNeutralParams(withParams({ fadeInSec: 0.5 }))).toBe(false);
    expect(isNeutralParams(withParams({ fadeOutSec: 2 }))).toBe(false);
    expect(isNeutralParams(withParams({ eq: { ...DEFAULT_PARAMS.eq, lowCut: true } }))).toBe(false);
    expect(isNeutralParams(withParams({ eq: { ...DEFAULT_PARAMS.eq, bands: [0, 0, 3, 0, 0] } }))).toBe(false);
    expect(isNeutralParams(withParams({ eq: { ...DEFAULT_PARAMS.eq, bands: [0, 0, 0, 0, -0.5] } }))).toBe(false);
  });

  test('identity pitch and speed with other effects still skips the stretcher, but is not neutral', () => {
    const eqOnly = withParams({ eq: { ...DEFAULT_PARAMS.eq, bands: [4, 0, 0, 0, 0] } });
    expect(isIdentityTone(eqOnly)).toBe(true);
    expect(isNeutralParams(eqOnly)).toBe(false);
  });
});
