/**
 * Admin text for the "Knowledge / RAG sources" panel: the backend sends stable codes (warnings, error codes), never prose,
 * and this file turns them into at()/atf() strings, so all nine admin locales show the same message
 * (KA in i18n/admin/ka/courseRagSources.ts, the other seven in i18n/admin/locales/courseRagSources.ts).
 */
import axios from 'axios';
import { at, atf } from '../../../../i18n/admin';
import type { RagDocument, RagSourceState, RagWarning } from '../../../../services/courseRagService';

const pct = (share?: number) => Math.round((share ?? 0) * 100);

export function ragWarningText(w: RagWarning): string {
  switch (w.code) {
    case 'SKIPPED_UNVERIFIED':
      return atf('{0} picked item(s) are not verified (draft, trash or internal) and are not used.', w.count ?? 0);
    case 'PENDING_REPLACEMENT':
      return atf('{0} document(s) have a newer version waiting for a check: the verified version is used until then.', w.count ?? 0);
    case 'LOCALE_MISMATCH':
      return atf('Only {0}% of the source text is in the generation language: check terms and translations in the preview.', pct(w.share));
    case 'LOW_COVERAGE':
      return atf('The sources cover only {0}% of the words of the course title and description: the syllabus may be narrower than the title.', pct(w.share));
    case 'TRUNCATED':
      return atf('{0} more matching passage(s) did not fit into one generation and were left out.', w.count ?? 0);
    case 'DROPPED_UNCITED':
      return atf('{0} item(s) without a source citation were removed from the draft.', w.count ?? 0);
    case 'EXTRACTIVE_FALLBACK':
      return at('AI was unavailable: the outline was taken word for word from the sources, without glossary and quick checks.');
    default:
      return '';
  }
}

export function ragErrorText(err: unknown): string {
  const response = axios.isAxiosError(err) ? err.response : undefined;
  const data = response?.data as { code?: string; message?: string } | undefined;
  switch (data?.code) {
    case 'NO_MATCHING_SOURCES':
      return at('None of the picked sources holds verified (published, public) material. Pick other sources, use auto-match, or add sections manually.');
    case 'COURSE_PUBLISHED':
      return at('The course is published: move it back to draft before building it from knowledge sources.');
    case 'ALREADY_BUILT':
      return at('This preview was already built or has expired. Generate it again.');
    case 'PREVIEW_NOT_FOUND':
      return at('This preview has expired. Generate the syllabus again.');
    case 'SOURCES_CHANGED':
      return at('Some sources of this preview are no longer published. Generate the preview again.');
    case 'BUILD_RUNNING':
      return at('A build is already running for this course.');
    default:
      if (response?.status === 429) return at('Too many course generations. Please wait a few minutes.');
      return at('Course generation from knowledge sources failed. Please try again.');
  }
}

/** What became of a cited document since the lesson was built; '' while nothing changed. */
export function sourceStateText(state: RagSourceState | undefined): string {
  switch (state) {
    case 'pending_replacement': return at('newer version waiting for a check; this one is still used');
    case 'replaced': return at('replaced by a newer verified version');
    case 'removed': return at('no longer published; not used');
    default: return '';
  }
}

/** The small script badge of a document: what language the material is mostly written in. */
export function scriptLabel(script: RagDocument['script']): string {
  switch (script) {
    case 'ka': return 'KA';
    case 'latin': return 'EN';
    case 'mixed': return 'KA/EN';
    case 'other': return at('other script');
    default: return '';
  }
}
