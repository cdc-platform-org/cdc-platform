/**
 * Knowledge curator - photo / video runs: third-party media are NEVER collected (owner rule 2026-12-18).
 * Exports: MAX_MEDIA_PER_RUN, MediaDeps, THIRD_PARTY_MEDIA_REASON, curateMedia.
 *
 * Until 2026-12-18 a PHOTO / VIDEO run turned allow-listed media pages found by the search layer into PENDING entries of Aia's media
 * hub. That is over: the "Videos and photos" tab (aia-media) holds only CDC's own media (knowledgeBase/mediaPolicy.ts), and no
 * third-party video, thumbnail or video address is published, embedded or linked. A PHOTO / VIDEO run now writes nothing and says
 * how to proceed instead: paste the transcript of an authoritative video (or describe the diagram) in the "distill" form, and the
 * concepts become an original Georgian note in "ცოდნის წყაროები" (distill.ts distillTranscript). No search, no network, no model call.
 * Kept as a module so old API callers (materialType PHOTO / VIDEO) get a clear answer rather than an error.
 */
import type { CuratorRunResult } from './curatorAgent';
import type { LinkValidator } from './linkValidator';
import type { SearchProvider } from './searchProviders';

/** No media entry is ever created by the agent any more; kept for the API's status payload. */
export const MAX_MEDIA_PER_RUN = 0;

export const THIRD_PARTY_MEDIA_REASON =
  'მესამე მხარის ვიდეო ან ფოტო საიტზე არ ქვეყნდება და აიას პასუხებში არ ჩანს. ჩასვით ვიდეოს ტრანსკრიპტი (ან დიაგრამის აღწერა) ფორმაში „ტრანსკრიპტიდან ცოდნის შექმნა“ - აგენტი მის შინაარსს ქართულ ცოდნის ჩანაწერად აქცევს.';

export interface MediaDeps {
  /** Not used any more (no search for media); accepted so existing callers keep compiling. */
  search: SearchProvider | null;
  validateLink?: LinkValidator;
  createEntry?: unknown;
}

export async function curateMedia(topic: string, _kind: 'video' | 'image', _deps: MediaDeps, result: CuratorRunResult): Promise<CuratorRunResult> {
  result.skipped.push({ source: topic, reason: THIRD_PARTY_MEDIA_REASON });
  return result;
}
