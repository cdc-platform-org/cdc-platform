// Run: node --test src/components/skillTest/__tests__/handoffNote.test.ts (Node >= 22.18 strips TS types).
// What the free diagnostic hands to the syllabus builder: with no area to fix it asks for depth and the ADVANCED level.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';

type Resolve = (specifier: string, context: unknown) => unknown;
// registerHooks exists in Node >= 22.15; this repo's @types/node predates it, hence the narrow cast.
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: unknown, next: Resolve) => unknown }) => void };
// handoffNote.ts imports its helper without a file extension (Next resolves that); plain Node needs ".ts" added.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !/\.[cm]?[jt]sx?$/.test(specifier)) return next(`${specifier}.ts`, context);
      throw error;
    }
  },
});
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
const { allAreasStrong, buildDiagnosticHandoff } = (await import('../handoffNote.ts')) as typeof import('../handoffNote');

const t = (key: string, options?: Record<string, unknown>) => `${key}${options && 'list' in options ? `[${String(options.list)}]` : ''}`;
const report = (over: Record<string, unknown>) => ({
  kind: 'goal' as const, goal: 'Python', level: 'ADVANCED' as const, percent: 100, correct: 7, total: 7, skills: [],
  strengths: ['Syntax', 'Data'], improve: [] as string[], gaps: [] as string[], ...over,
}) as Parameters<typeof buildDiagnosticHandoff>[1];

test('no gap and nothing to strengthen: deepen, at ADVANCED, even when the overall level reads intermediate', () => {
  assert.equal(allAreasStrong({ gaps: [], improve: [] }), true);
  const handoff = buildDiagnosticHandoff(t, report({ level: 'INTERMEDIATE', percent: 78 }));
  assert.equal(handoff.level, 'ADVANCED');
  assert.match(handoff.note, /handoff\.deepen\[Syntax; Data\]/);
  assert.doesNotMatch(handoff.note, /handoff\.strong/); // "already strong, keep it brief" would shrink the course
});

test('a gap or an area to strengthen keeps the gap-driven note and the diagnostic level', () => {
  for (const over of [{ gaps: ['Loops'] }, { improve: ['Loops'] }]) {
    assert.equal(allAreasStrong({ gaps: [], improve: [], ...over }), false);
    const handoff = buildDiagnosticHandoff(t, report({ ...over, level: 'INTERMEDIATE', percent: 70 }));
    assert.equal(handoff.level, 'INTERMEDIATE');
    assert.doesNotMatch(handoff.note, /handoff\.deepen/);
    assert.match(handoff.note, /handoff\.(gaps|improve)\[Loops\]/);
  }
});
