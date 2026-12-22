/**
 * render.ts and the captions of a lesson video: the player draws them (burnCaptions: false), so the picture must stay clean, and the
 * `cues` it returns must follow the audio also when several captions were spoken in one Gemini request (captionSpeech.ts).
 * Without this a dropped `burnCaption` still compiles, and every new lesson video shows its captions twice.
 * Speech, ffmpeg and the slide picture are replaced: this is about what render.ts passes on, not about how a frame looks.
 */
const frameSvg = jest.fn((_frame: { caption: string; burnCaption?: boolean }) => '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"/>');
jest.mock('../slideSvg', () => ({ frameSvg: (frame: { caption: string; burnCaption?: boolean }) => frameSvg(frame) }));
jest.mock('../../learning/lessonVideoRender', () => ({ ...jest.requireActual('../../learning/lessonVideoRender'), ffmpeg: jest.fn(async () => undefined) }));
// Every slide is one spoken block of 4 seconds; its second caption starts at 1.6 s.
jest.mock('../captionSpeech', () => ({
  speakSlide: jest.fn(async (captions: string[], opts: { nextFile: () => string }) => [{ file: opts.nextFile(), seconds: 4, captions, starts: captions.map((_c, i) => i * 1.6) }]),
}));

import { CAPTION_GAP_SECONDS } from '../../learning/lessonBlueprint';
import type { TutorialPlan } from '../plan';
import { renderTutorialVideo } from '../render';

const plan = {
  title: 'Test',
  slides: [
    { kind: 'title', title: 'One', bullets: [], narration: 'First line. Second line.' },
    { kind: 'content', title: 'Two', bullets: ['Point'], narration: 'Third line. Fourth line.' },
  ],
  checkpoints: [],
} as unknown as TutorialPlan;
const render = (burnCaptions?: boolean) => renderTutorialVideo({ plan, language: 'ka', music: null, outMp4: 'unused.mp4', burnCaptions });
const burned = () => frameSvg.mock.calls.map(([frame]) => frame.burnCaption);

beforeEach(() => frameSvg.mockClear());

test('a lesson video has no caption in any of its pictures', async () => {
  await render(false);
  expect(burned()).toEqual([false, false, false, false]);
});

test('other tutorial videos keep their captions in the picture', async () => {
  await render();
  expect(burned()).toEqual([true, true, true, true]);
});

test('the player gets every caption with its time, also inside a block spoken in one request', async () => {
  const { cues } = await render(false);
  expect(cues.map((c) => c.text)).toEqual(['First line.', 'Second line.', 'Third line.', 'Fourth line.']);
  // The second slide starts after the first block and its breath, in whole frames (25 a second).
  const second = Math.ceil((4 + CAPTION_GAP_SECONDS) * 25) / 25;
  const expected = [[0, 1.6], [1.6, 4], [second, second + 1.6], [second + 1.6, second + 4]];
  cues.forEach((cue, i) => {
    expect(cue.start).toBeCloseTo(expected[i][0], 5);
    expect(cue.end).toBeCloseTo(expected[i][1], 5);
  });
});
