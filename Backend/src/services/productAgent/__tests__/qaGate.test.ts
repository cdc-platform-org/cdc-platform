// Vision QA gate: format-specific checks go to the main tier, a failed
// picture is regenerated once with the reasons, a second failure in strict
// mode throws QaFailedError, and every verdict is recorded on the run.
import sharp from 'sharp';
import { gatewayChat, gatewayImage } from '../../aiGateway';
import { generateArtwork, RunCost } from '../ai';
import { inspectArtwork, QaFailedError } from '../qa';

jest.mock('../../aiGateway', () => ({ gatewayChat: jest.fn(), gatewayImage: jest.fn() }));
const chat = jest.mocked(gatewayChat);
const image = jest.mocked(gatewayImage);

let png: Buffer;
beforeAll(async () => {
  png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#ffffff' } }).png().toBuffer();
});

const verdict = (ok: boolean, problems: string[] = []) => ({ content: JSON.stringify({ ok, problems }), usage: { promptTokens: 100, completionTokens: 20 }, deployment: 'gpt-4o', attempts: 1, waitedMs: 0 });
const imageOk = () => ({ success: true as const, deployment: 'gpt-image-2', latencyMs: 1, requestId: null, mimeType: 'image/png', byteSize: 1, buffer: png, attempts: 1, waitedMs: 0, usage: { inputTokens: 100, outputTokens: 1600 } });

beforeEach(() => {
  chat.mockReset();
  image.mockReset();
  image.mockImplementation(async () => imageOk());
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('inspectArtwork', () => {
  it.each([
    ['coloring', /closed|grey/i],
    ['sticker', /separate|edge/i],
    ['pod', /plain|edge/i],
    ['art', /text|watermark/i],
  ] as const)('sends the %s checklist to the main tier', async (kind, pattern) => {
    chat.mockResolvedValueOnce(verdict(false, ['grey shading']));
    const res = await inspectArtwork(new RunCost(), png, kind);
    expect(res).toEqual({ ok: false, problems: ['grey shading'] });
    const call = chat.mock.calls[0][0];
    expect(call.tier).toBe('main');
    const text = JSON.stringify(call.messages);
    expect(text).toMatch(pattern);
  });

  it('never blocks production when the inspector itself fails', async () => {
    chat.mockRejectedValueOnce(new Error('timeout'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await inspectArtwork(new RunCost(), png, 'coloring')).toEqual({ ok: true, problems: [] });
  });
});

describe('generateArtwork QA flow', () => {
  it('passes first time: one image, one verdict', async () => {
    chat.mockResolvedValueOnce(verdict(true));
    const cost = new RunCost();
    await generateArtwork(cost, { prompt: 'p', size: '1024x1024', quality: 'medium', qa: 'coloring', strictQa: true });
    expect(image).toHaveBeenCalledTimes(1);
    expect(cost.qa).toHaveLength(1);
    expect(cost.qa[0]).toMatchObject({ kind: 'coloring', attempt: 1, ok: true });
  });

  it('regenerates once with the reasons and accepts a passing second picture', async () => {
    chat.mockResolvedValueOnce(verdict(false, ['broken lines'])).mockResolvedValueOnce(verdict(true));
    const cost = new RunCost();
    await generateArtwork(cost, { prompt: 'p', size: '1024x1024', quality: 'medium', qa: 'coloring', strictQa: true });
    expect(image).toHaveBeenCalledTimes(2);
    expect(image.mock.calls[1][0].prompt).toContain('broken lines');
    expect(cost.qa.map((v) => v.ok)).toEqual([false, true]);
  });

  it('throws QaFailedError when the second picture fails too (strict)', async () => {
    chat.mockResolvedValueOnce(verdict(false, ['grey shading'])).mockResolvedValueOnce(verdict(false, ['text in the art']));
    const cost = new RunCost();
    const err = await generateArtwork(cost, { prompt: 'p', size: '1024x1024', quality: 'medium', qa: 'coloring', strictQa: true }).catch((e) => e);
    expect(err).toBeInstanceOf(QaFailedError);
    expect(err.problems).toEqual(['text in the art']);
    expect(cost.qa).toHaveLength(2);
  });

  it('keeps the old lenient behaviour without strictQa (second picture used, no second check)', async () => {
    chat.mockResolvedValueOnce(verdict(false, ['frame shown']));
    const cost = new RunCost();
    await expect(generateArtwork(cost, { prompt: 'p', size: '1024x1024', quality: 'medium', qa: 'art' })).resolves.toBeInstanceOf(Buffer);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(image).toHaveBeenCalledTimes(2);
  });
});
