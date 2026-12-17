// The group mentor (Cohort Manager & AI Assistant) is text only: hints, checks and feedback are text, and nothing in it may start a speech or
// audio generation, because every such call costs money per student. This guards the cost decision: if someone wires TTS in, this fails.
import fs from 'fs';
import path from 'path';

const repo = path.resolve(__dirname, '../../../../..');
const roots = [
  path.join(repo, 'Backend/src/services/courseMentorAgent'),
  path.join(repo, 'Backend/src/routes/courseMentor.ts'),
  path.join(repo, 'Backend/src/routes/courseMentorLearn.ts'),
  path.join(repo, 'Frontend/src/components/tools/courseMentor'),
  path.join(repo, 'Frontend/pages/dashboard/tools/course-mentor'),
];
const AUDIO = /geminiTts|azureSpeech|synthesizeSpeech|synthesizeNarration|speechSynthesis|SpeechSynthesisUtterance|new\s+Audio\(|AudioContext|<audio[\s>]|\.mp3|\.wav/;

function files(p: string): string[] {
  const st = fs.statSync(p);
  if (st.isFile()) return /\.(ts|tsx)$/.test(p) ? [p] : [];
  return fs.readdirSync(p).flatMap((n) => (n === '__tests__' || n === 'node_modules' ? [] : files(path.join(p, n))));
}

describe('group mentor stays text only', () => {
  it('no speech / audio generation or playback in its backend or frontend code', () => {
    const hits = roots.flatMap(files).filter((f) => AUDIO.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(repo, f));
    expect(hits).toEqual([]);
  });

  it('actually scans files (the guard cannot pass on an empty list)', () => {
    expect(roots.flatMap(files).length).toBeGreaterThan(30);
  });
});
