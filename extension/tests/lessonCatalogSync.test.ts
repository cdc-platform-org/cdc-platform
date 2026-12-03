// The backend's lesson catalog (Backend/src/config/officeTutorLessons.json) must match the lessons
// shipped in the extension; fix with `pnpm sync-lessons`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs build script without types
import { buildCatalog } from '../scripts/sync-backend-lessons.mjs';

describe('backend lesson catalog', () => {
  it('is in sync with src/lessons/data', () => {
    const backend = JSON.parse(readFileSync(join(__dirname, '..', '..', 'Backend', 'src', 'config', 'officeTutorLessons.json'), 'utf8'));
    expect(backend).toEqual(buildCatalog());
  });
});
