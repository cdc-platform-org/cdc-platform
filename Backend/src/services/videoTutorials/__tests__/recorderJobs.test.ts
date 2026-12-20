import { QUEUE_TIMEOUT_MS, RECORDING_TIMEOUT_MS, RecorderJob, addResult, claimNext, expireStale, finishJob, newJobId, trimJobs } from '../recorderJobs';
import { workerKeyMatches } from '../../../routes/tutorialRecorderWorker';

const T0 = Date.parse('2026-12-17T10:00:00Z');
const job = (over: Partial<RecorderJob> = {}): RecorderJob => ({
  id: newJobId(), itemKey: 'custom:aia', title: 'AIA', storyboard: 'aia', languages: ['ka'], status: 'queued',
  createdAt: new Date(T0).toISOString(), createdById: 'u1', results: {}, ...over,
});
const video = { mp4Url: 'https://cdn.test/a.mp4', srt: '1\n00:00:00,000 --> 00:00:01,000\nx\n', seconds: 40, renderedAt: 'x', source: 'screen-recording' as const };

describe('recorder queue', () => {
  it('hands out the oldest queued job, one at a time', () => {
    const older = job({ createdAt: new Date(T0 - 1000).toISOString() });
    const newer = job();
    const first = claimNext([newer, older], T0);
    expect(first.job?.id).toBe(older.id);
    expect(first.jobs.find((j) => j.id === older.id)?.status).toBe('recording');
    expect(claimNext(first.jobs, T0).job).toBeNull();
    expect(claimNext([], T0).job).toBeNull();
  });

  it('a job with approved scripts goes only to a recorder that plays them (protocol 2); an old job to any recorder', () => {
    const scripted = job({ createdAt: new Date(T0 - 1000).toISOString(), scripts: { ka: [{ narration: 'გამარჯობა', actions: [] }] } });
    const legacy = job();
    // An older recorder image skips the scripted job (it would write its own words) and takes the old one.
    expect(claimNext([scripted, legacy], T0).job?.id).toBe(legacy.id);
    expect(claimNext([scripted], T0, 1).job).toBeNull();
    expect(claimNext([scripted, legacy], T0, 2).job?.id).toBe(scripted.id);
  });

  it('takes a video only while recording and only in a language that was asked for', () => {
    const recording = job({ status: 'recording', claimedAt: new Date(T0).toISOString() });
    expect(addResult([recording], recording.id, 'en', video).error).toBeDefined();
    expect(addResult([job()], 'rec_x', 'ka', video).error).toBeDefined();
    const ok = addResult([recording], recording.id, 'ka', video);
    expect(ok.error).toBeUndefined();
    expect(ok.jobs[0].results.ka?.mp4Url).toBe(video.mp4Url);
  });

  it('finishes into review with videos, failed without; a failure reason is kept short', () => {
    const withVideo = job({ status: 'recording', results: { ka: video } });
    expect(finishJob([withVideo], withVideo.id, { ok: true }, T0).jobs[0].status).toBe('review');
    const empty = job({ status: 'recording' });
    // 1000 characters: room for several languages' step + model + provider reason (the worker sends at most that).
    const failed = finishJob([empty], empty.id, { ok: false, error: 'x'.repeat(1900) }, T0).jobs[0];
    expect(failed.status).toBe('failed');
    expect(failed.error).toHaveLength(1000);
    expect(finishJob([job()], 'nope', { ok: true }, T0).error).toBeDefined();
    expect(finishJob([empty], empty.id, { ok: true }, T0).jobs[0].status).toBe('failed');
  });

  it('gives up a recording just after its own timeout, keeping what it uploaded for review', () => {
    const stuck = job({ status: 'recording', claimedAt: new Date(T0).toISOString() });
    const half = job({ status: 'recording', claimedAt: new Date(T0).toISOString(), results: { ka: video } });
    expect(RECORDING_TIMEOUT_MS).toBeGreaterThan(60 * 60 * 1000); // above the Azure replica timeout (provision.ps1)
    expect(RECORDING_TIMEOUT_MS).toBeLessThan(2 * 60 * 60 * 1000);
    expect(expireStale([stuck], T0 + RECORDING_TIMEOUT_MS)[0].status).toBe('recording');
    const [s, h] = expireStale([stuck, half], T0 + RECORDING_TIMEOUT_MS + 1);
    expect(s).toMatchObject({ status: 'failed', error: expect.stringMatching(/did not finish/) });
    expect(h.status).toBe('review');
  });

  it('gives up a request nobody claimed after a day, not before', () => {
    const waiting = job();
    expect(QUEUE_TIMEOUT_MS).toBe(24 * 60 * 60 * 1000);
    expect(expireStale([waiting], T0 + QUEUE_TIMEOUT_MS)[0].status).toBe('queued');
    expect(expireStale([waiting], T0 + QUEUE_TIMEOUT_MS + 1)[0]).toMatchObject({ status: 'failed', error: expect.stringMatching(/never started/) });
  });

  it('keeps open jobs when trimming old ones', () => {
    const many = Array.from({ length: 60 }, (_, i) => job({ status: 'closed', createdAt: new Date(T0 + i).toISOString() }));
    const open = job({ status: 'review', createdAt: new Date(T0 - 10_000).toISOString() });
    const kept = trimJobs([...many, open]);
    expect(kept).toHaveLength(40);
    expect(kept.some((j) => j.id === open.id)).toBe(true);
  });
});

describe('worker key', () => {
  const key = 'k'.repeat(40);
  it('matches only the exact bearer key, and never a short or missing configured key', () => {
    expect(workerKeyMatches(`Bearer ${key}`, key)).toBe(true);
    expect(workerKeyMatches(`Bearer ${key}x`, key)).toBe(false);
    expect(workerKeyMatches(key, key)).toBe(false);
    expect(workerKeyMatches(undefined, key)).toBe(false);
    expect(workerKeyMatches('Bearer short', 'short')).toBe(false);
    expect(workerKeyMatches('Bearer ', undefined)).toBe(false);
  });
});
