/**
 * What the lesson player draws over an AI video lesson: its captions and callout cards (lessonCallouts.ts), for every language and
 * voice of ONE lesson, keyed by the video file. Separate from the curriculum answer, which would grow by tens of KB per video.
 * Videos rendered before captions were stored have them burned into the picture and are simply absent here.
 * Cards made from a document that was withdrawn or replaced since the render are left out (courseRagGeneration/sourceStatus.ts).
 */
import { resolveSources } from '../courseRagGeneration/sourceStatus';
import type { CitedDocument } from '../courseRagGeneration/sourceStatus';
import type { CalloutKind, CaptionCue, TimedCallout } from './lessonCallouts';
import { storedVideos } from './lessonInteractive';

export interface PublicCallout { start: number; end: number; kind: CalloutKind; title: string; text: string; source?: string }
export interface VideoOverlays { captions: CaptionCue[]; callouts: PublicCallout[] }

const keyOf = (d: CitedDocument) => `${d.documentId ?? ''}|${d.sourceKey}`;

export async function lessonVideoOverlays(lesson: { generatedContent?: unknown }): Promise<Record<string, VideoOverlays>> {
  const videos = Object.values(storedVideos(lesson)).flatMap((v) => (v ? [v, ...Object.values(v.voices ?? {})] : [])).filter((v) => v.captions?.length);
  const cards = videos.flatMap((v) => v.callouts ?? []);
  const live = new Set<string>();
  try {
    const { statuses } = await resolveSources(cards.flatMap((c) => c.documents ?? []));
    for (const s of statuses) if (s.state === 'live' || s.state === 'pending_replacement') live.add(keyOf(s));
  } catch (err) {
    // The captions still work; a card whose document cannot be checked is not shown.
    console.warn('[lessonOverlays] sources could not be checked:', err instanceof Error ? err.message : err);
  }
  const visible = (c: TimedCallout) => (c.documents ?? []).every((d) => live.has(keyOf(d)));
  return Object.fromEntries(videos.map((v) => [v.mp4Url, {
    captions: v.captions!,
    callouts: (v.callouts ?? []).filter(visible).map(({ start, end, kind, title, text, source }) => ({ start, end, kind, title, text, ...(source ? { source } : {}) })),
  }]));
}
