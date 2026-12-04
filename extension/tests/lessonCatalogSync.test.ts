// The backend's lesson catalog (Backend/src/config/officeTutorLessons.json) must match the lessons
// shipped in the extension; fix with `pnpm sync-lessons` (scripts/sync-backend-lessons.mjs).
import backend from '../../Backend/src/config/officeTutorLessons.json';
import { LESSONS } from '../src/lessons';

describe('backend lesson catalog', () => {
  it('is in sync with src/lessons/data', () => {
    const fromExtension = LESSONS.map((l) => ({
      id: l.id,
      app: l.app,
      level: l.level,
      order: l.order,
      title: l.title,
      summary: l.summary,
      keywords: l.keywords ?? [],
      steps: l.steps.length,
    }));
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    expect([...backend].sort(byId)).toEqual(fromExtension.sort(byId));
  });
});
