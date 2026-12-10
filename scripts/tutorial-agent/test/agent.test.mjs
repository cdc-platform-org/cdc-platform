// Run: node --test scripts/tutorial-agent/test/agent.test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pickAuthMode } from '../lib/auth.mjs';
import { parseEnv } from '../lib/env.mjs';
import { frameList, retime } from '../lib/ffmpeg.mjs';
import { loadTool, staleSelectors } from '../lib/repo.mjs';
import { buildStoryboard, validateSteps } from '../lib/storyboard.mjs';
import { buildSrt, srtTime } from '../lib/subtitles.mjs';

const agentDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(agentDir, '../..');

test('qr-generator: storyboard fits the brief and its selectors exist in the source', async () => {
  const tool = loadTool(repoRoot, agentDir, 'qr-generator');
  const board = await buildStoryboard(tool, { env: () => assert.fail('a configured tool must not read provider settings') });
  assert.ok(board.steps.length >= 4 && board.steps.length <= 6);
  assert.ok(board.estimatedSeconds >= 30 && board.estimatedSeconds <= 50, String(board.estimatedSeconds));
  assert.deepEqual(staleSelectors(board.steps, tool.sources.map((s) => s.text).join('\n')), []);
});

test('storyboard rejects off-site navigation and unknown actions', () => {
  for (const url of ['https://evil.example', '//evil.example', '/\\evil.example']) {
    assert.throws(() => validateSteps([{ narration: 'x', actions: [{ type: 'navigate', url }] }]), /relative path/);
  }
  assert.throws(() => validateSteps([{ narration: 'x', actions: [{ type: 'evaluate', selector: 'body' }] }]), /unknown action/);
  assert.throws(() => loadTool(repoRoot, agentDir, '../secrets'), /Invalid tool slug/);
});

test('demo auth is refused for a non-local site', () => {
  assert.equal(pickAuthMode({ baseUrl: 'http://localhost:3000' }), 'demo');
  assert.equal(pickAuthMode({ baseUrl: 'https://www.cdc.org.ge' }), 'none');
  assert.throws(() => pickAuthMode({ requested: 'demo', baseUrl: 'https://www.cdc.org.ge' }), /local/);
});

test('auth mistakes stop the run before any speech is generated', () => {
  assert.throws(() => pickAuthMode({ requested: 'Demo', baseUrl: 'http://localhost:3000' }), /Unknown/);
  assert.throws(() => pickAuthMode({ requested: 'token', baseUrl: 'http://localhost:3000' }), /needs/);
});

test('subtitles cover each clip and stay in order', () => {
  assert.equal(srtTime(3661.5), '01:01:01,500');
  const srt = buildSrt([{ text: 'One two three. '.repeat(10), at: 1, duration: 6 }], '9:16');
  const times = [...srt.matchAll(/(\S+) --> (\S+)/g)];
  assert.ok(times.length > 1);
  assert.equal(times[0][1], '00:00:01,000');
  assert.equal(times.at(-1)[2], '00:00:07,000');
});

test('retime closes dead air and keeps short steps as recorded', () => {
  const out = retime({ frames: [{ at: 0 }, { at: 11 }], starts: [1, 21], total: 24, durations: [4, 2] }, 1);
  assert.deepEqual(out.starts, [1, 6]);
  assert.equal(out.total, 9);
  assert.equal(out.frames[1].at, 3.5);
});

test('frame list keeps each frame until the next one', () => {
  assert.match(frameList([{ file: 'a.jpg', at: 0 }, { file: 'b.jpg', at: 1.5 }], 4), /a\.jpg'\nduration 1\.500\nfile 'b\.jpg'\nduration 2\.500/);
});

test('env parsing handles quotes and trailing comments', () => {
  assert.deepEqual(parseEnv('A_KEY="v # not a comment"\nB_REGION=westeurope   # note\n# C=1'), { A_KEY: 'v # not a comment', B_REGION: 'westeurope' });
});
