/**
 * Links a mentor types in (course intro video, lesson resources) may point anywhere, except at a video of the
 * platform's shared Bunny library that is not theirs: that would show another course's content on their page.
 */
import { BUNNY_CDN_HOSTNAME } from '../../utils/env';
import { mentorOwnsVideo } from './lessonVideoStore';
import { parseLibraryEmbed } from '../integrations/bunnySignedEmbed';

// As loose as the player's own pattern (VideoEmbed.tsx): whatever it could pick up as an id is checked here.
const ID = /[0-9a-f-]{36}/gi;
// Browsers delete tabs and line breaks anywhere inside a URL, so every check reads the link as they will.
const asBrowserReads = (value: string) => value.replace(/[\t\n\r]/g, '').trim();
const LIBRARY_HOSTS = ['mediadelivery.net', 'video.bunnycdn.com', BUNNY_CDN_HOSTNAME.toLowerCase()].filter(Boolean);

const decoded = (value: string) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

function pointsAtLibrary(value: string): boolean {
  // The parsed host catches what a browser would normalise; the plain text catches a link inside other text.
  let host = '';
  try {
    host = new URL(value, 'https://relative.invalid').hostname;
  } catch {
    // not a URL: the text check below still applies
  }
  const text = decoded(value).toLowerCase();
  return LIBRARY_HOSTS.some((library) => host === library || host.endsWith(`.${library}`) || text.includes(library));
}

/** Whether any newly added value would run code or open local data when clicked, instead of loading a page. */
export function hasUnsafeLink(values: (string | null | undefined)[], alreadyThere: (string | null)[] = []): boolean {
  return values.some((value) => !!value && !alreadyThere.includes(value) && /^[\u0000-\u0020]*(javascript|data|vbscript|file):/i.test(asBrowserReads(value)));
}

/**
 * Whether any newly added value links to a library video the mentor does not own. Values the record already
 * had are left alone, so an admin's link never blocks the mentor's other edits.
 */
export async function hasForeignVideoLink(values: (string | null | undefined)[], mentorId: string, alreadyThere: (string | null)[] = []): Promise<boolean> {
  for (const value of values) {
    if (!value || alreadyThere.includes(value)) continue;
    // A signature on a pasted link is 64 hex characters, which would otherwise read as one more id.
    const link = asBrowserReads(value).replace(/([?&]token=)[0-9a-f]{64}(?![0-9a-f-])/gi, '$1');
    if (!pointsAtLibrary(link)) continue;
    // Bunny's own links need no escapes, and an escaped character would hide an id from the check below.
    const ids = link.includes('%') ? null : link.match(ID);
    if (!ids) return true;
    for (const id of ids) {
      if (!(await mentorOwnsVideo(id, mentorId))) return true;
    }
  }
  return false;
}

/**
 * For writers whose link gets signed on the way out (sellers, trainers): true when it names a library video that
 * is not theirs. Reads the link exactly as the signer does, so nothing it would sign can slip past.
 */
export async function isForeignEmbed(value: string | null | undefined, userId: string): Promise<boolean> {
  const parsed = value ? parseLibraryEmbed(value) : null;
  return !!parsed && !(await mentorOwnsVideo(parsed.videoId, userId));
}
