/** Free skill diagnostic - the question bank registry. Exports: TRACKS, trackById, QUESTIONS_PER_TRACK, plus the shared types. */
import { aiToolsTrack } from './aiTools';
import { designTrack } from './design';
import { programmingTrack } from './programming';
import { TrackDef } from './types';

export * from './types';

export const TRACKS: readonly TrackDef[] = [designTrack, programmingTrack, aiToolsTrack];
export const trackById = (id: string): TrackDef | undefined => TRACKS.find((track) => track.id === id);
