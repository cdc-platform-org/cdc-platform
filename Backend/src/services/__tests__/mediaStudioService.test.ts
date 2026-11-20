/** Notes use the recovered transcript so text-provider fallback stays available. */
import { callTextModelPlain, AiAgentError } from '../ai/aiAgentService';
import { transcribeFromYoutube } from '../ai/mediaStudioService';

jest.mock('../ai/aiAgentService', () => ({ ...jest.requireActual('../ai/aiAgentService'), callTextModelPlain: jest.fn() }));
const ai = jest.mocked(callTextModelPlain);
beforeEach(() => ai.mockReset());

test('only transcription needs the audio reference; notes summarize its exact recovered text', async () => {
  ai.mockResolvedValueOnce('We are learning to build a website.').mockResolvedValueOnce('## Key Points\n- Website development.');
  const result = await transcribeFromYoutube('https://www.youtube.com/watch?v=abc123xyz');
  expect(result).toEqual({ transcript: 'We are learning to build a website.', notes: '## Key Points\n- Website development.' });
  expect(ai.mock.calls[0][2]).toEqual({ fileUri: 'https://www.youtube.com/watch?v=abc123xyz' });
  expect(ai.mock.calls[1][2]).toBeUndefined();
  expect(ai.mock.calls[1][0]).toContain('<transcript>\nWe are learning to build a website.\n</transcript>');
});

test('an optional notes failure preserves the full transcript', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    ai.mockResolvedValueOnce('Recovered words.').mockRejectedValueOnce(new AiAgentError('Temporary failure'));
    expect(await transcribeFromYoutube('https://youtu.be/abc123xyz')).toEqual({ transcript: 'Recovered words.', notes: '' });
  } finally { log.mockRestore(); }
});

test('an empty transcript is rejected before generating notes', async () => {
  ai.mockResolvedValueOnce('   ');
  await expect(transcribeFromYoutube('https://youtu.be/abc123xyz')).rejects.toMatchObject({ status: 422 });
  expect(ai).toHaveBeenCalledTimes(1);
});
