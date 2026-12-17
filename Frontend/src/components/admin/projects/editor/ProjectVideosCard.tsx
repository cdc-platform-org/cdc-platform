// Videos of the admin project editor: a YouTube / Vimeo / Bunny Stream link, or an MP4/WebM file uploaded through the existing
// admin media upload (services/adminMediaService.ts -> /api/admin/media/video, 100 MB, the server checks the bytes). Each video
// can be renamed, replaced or removed. The backend accepts the same links (Backend services/content/projectVideos.ts); the public
// /projects modal plays them with shared/VideoEmbed.tsx.
import { useEffect, useRef, useState } from 'react';
import { Film, Link2, Loader2, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { parseVideoUrl } from '../../../shared/VideoEmbed';
import { MEDIA_LIMITS, uploadAdminMedia, validateMediaFile } from '../../../../services/adminMediaService';
import { PROJECT_MAX_VIDEOS } from '../../../../services/adminProjectsService';
import type { ProjectVideo } from '../../../../types/project';
import { at, atf } from '../../../../i18n/admin';
import { apiErrorText } from './useProjectEditor';
import { inputClass } from './ProjectInfoCard';

const KIND_LABEL = { youtube: 'YouTube', vimeo: 'Vimeo', bunny: 'Bunny Stream', file: 'Video file' } as const;

/** A link the site can play (https YouTube / Vimeo / Bunny Stream). A file is uploaded, never linked from another host. */
function linkProblem(url: string): string | null {
  const parsed = parseVideoUrl(url);
  if (!parsed || !url.startsWith('https://')) return at('Paste a full https link to a YouTube, Vimeo or Bunny Stream video.');
  if (parsed.kind === 'file') return at('Upload the video file instead of linking it.');
  return null;
}

function VideoThumb({ url }: { url: string }) {
  const parsed = parseVideoUrl(url);
  const [vimeoThumb, setVimeoThumb] = useState<string | null>(null);
  const vimeoUrl = parsed?.kind === 'vimeo' ? url : null;
  useEffect(() => {
    if (!vimeoUrl) return undefined;
    // Vimeo's public oEmbed answer carries the thumbnail (CORS-enabled); YouTube's thumbnail has a fixed address instead.
    const stop = new AbortController();
    fetch(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(vimeoUrl)}`, { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { thumbnail_url?: unknown } | null) => { if (typeof d?.thumbnail_url === 'string' && d.thumbnail_url.startsWith('https://')) setVimeoThumb(d.thumbnail_url); })
      .catch(() => { /* no thumbnail: the icon stays */ });
    return () => stop.abort();
  }, [vimeoUrl]);

  const box = 'w-28 aspect-video shrink-0 rounded-lg overflow-hidden bg-gray-900 flex items-center justify-center';
  if (parsed?.kind === 'youtube') {
    // eslint-disable-next-line @next/next/no-img-element
    return <div className={box}><img src={`https://i.ytimg.com/vi/${parsed.id}/mqdefault.jpg`} alt="" loading="lazy" className="w-full h-full object-cover" /></div>;
  }
  if (parsed?.kind === 'vimeo' && vimeoThumb) {
    // eslint-disable-next-line @next/next/no-img-element
    return <div className={box}><img src={vimeoThumb} alt="" loading="lazy" className="w-full h-full object-cover" /></div>;
  }
  if (parsed?.kind === 'file') {
    // The first frame is the preview; nothing plays or downloads beyond the metadata.
    return <div className={box}><video src={url} preload="metadata" muted playsInline className="w-full h-full object-cover" /></div>;
  }
  return <div className={box}><Film className="w-6 h-6 text-gray-400" /></div>;
}

function VideoForm({ onDone, onCancel }: { onDone: (video: ProjectVideo) => void; onCancel: () => void }) {
  const [link, setLink] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const addLink = () => {
    const url = link.trim();
    const p = linkProblem(url);
    if (p) { setProblem(p); return; }
    onDone({ url });
  };

  const addFile = async (file: File | undefined) => {
    if (!file) return;
    const p = validateMediaFile(file, 'video');
    if (p) { setProblem(at(p)); return; }
    setProblem(null); setPercent(0);
    try {
      const url = await uploadAdminMedia(file, 'video', setPercent);
      onDone({ url, title: file.name.replace(/\.[^.]+$/, '').slice(0, 200) });
    } catch (err) {
      setProblem(apiErrorText(err, at('The upload failed. Please try again.')));
    } finally {
      setPercent(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2">
      <label htmlFor="project-video-link" className="flex items-center gap-1.5 text-xs font-semibold text-gray-700"><Link2 className="w-3.5 h-3.5" /> {at('YouTube or Vimeo link')}</label>
      <div className="flex gap-2">
        <input
          id="project-video-link"
          className={inputClass}
          placeholder="https://www.youtube.com/watch?v=…"
          value={link}
          disabled={percent !== null}
          onChange={(e) => { setLink(e.target.value); setProblem(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }}
        />
        <button type="button" onClick={addLink} disabled={!link.trim() || percent !== null} className="shrink-0 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white border-none cursor-pointer disabled:opacity-50">{at('Add')}</button>
      </div>
      <div className="flex items-center gap-2 text-[11px] text-gray-400">
        <span className="h-px flex-1 bg-gray-200" /> {at('or')} <span className="h-px flex-1 bg-gray-200" />
      </div>
      <button type="button" disabled={percent !== null} onClick={() => fileInput.current?.click()} className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 cursor-pointer hover:border-indigo-400 disabled:opacity-60">
        {percent !== null ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> {atf('Uploading… {0}%', percent)}</> : <><Upload className="w-3.5 h-3.5" /> {atf('Upload a video file (MP4 or WebM, up to {0} MB)', MEDIA_LIMITS.video.maxMb)}</>}
      </button>
      <input ref={fileInput} type="file" accept={MEDIA_LIMITS.video.accept} className="hidden" onChange={(e) => addFile(e.target.files?.[0])} />
      {problem && <p className="text-xs text-red-600">{problem}</p>}
      <button type="button" onClick={onCancel} disabled={percent !== null} className="text-xs text-gray-500 bg-transparent border-none cursor-pointer disabled:opacity-50">{at('Cancel')}</button>
    </div>
  );
}

export default function ProjectVideosCard({ videos, onChange }: { videos: ProjectVideo[]; onChange: (videos: ProjectVideo[]) => void }) {
  // 'new' = adding, a number = replacing that video, null = no form open.
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const full = videos.length >= PROJECT_MAX_VIDEOS;

  const done = (video: ProjectVideo) => {
    if (editing === 'new') onChange([...videos, video]);
    else if (typeof editing === 'number') onChange(videos.map((v, i) => (i === editing ? { url: video.url, title: v.title || video.title } : v)));
    setEditing(null);
  };

  return (
    <section className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col gap-3">
      <h2 className="text-sm font-bold text-gray-900">{at('Add a video')}</h2>
      {videos.length === 0 && editing === null && <p className="text-xs text-gray-400">{at('No videos yet. Add a YouTube or Vimeo link, or upload a file.')}</p>}
      {videos.map((video, i) => {
        const kind = parseVideoUrl(video.url)?.kind;
        return (
          <div key={`${video.url}-${i}`} className="space-y-2">
            <div className="flex gap-3 items-start">
              <VideoThumb url={video.url} />
              <div className="min-w-0 flex-1 space-y-1">
                <input
                  className={`${inputClass} py-1.5 text-xs`}
                  placeholder={at('Video title (optional)')}
                  maxLength={200}
                  value={video.title ?? ''}
                  onChange={(e) => onChange(videos.map((v, j) => (j === i ? { ...v, title: e.target.value } : v)))}
                />
                <p className="text-[11px] text-gray-400 truncate">
                  {kind ? at(KIND_LABEL[kind]) : ''} · <a href={video.url} target="_blank" rel="noopener noreferrer" className="text-gray-400 hover:text-indigo-600">{video.url}</a>
                </p>
                <div className="flex gap-3">
                  <button type="button" onClick={() => setEditing(i)} className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 bg-transparent border-none cursor-pointer p-0">
                    <RefreshCw className="w-3 h-3" /> {at('Replace')}
                  </button>
                  <button type="button" onClick={() => { onChange(videos.filter((_, j) => j !== i)); setEditing(null); }} className="inline-flex items-center gap-1 text-xs font-medium text-red-600 bg-transparent border-none cursor-pointer p-0">
                    <Trash2 className="w-3 h-3" /> {at('Delete')}
                  </button>
                </div>
              </div>
            </div>
            {editing === i && <VideoForm onDone={done} onCancel={() => setEditing(null)} />}
          </div>
        );
      })}
      {editing === 'new' ? (
        <VideoForm onDone={done} onCancel={() => setEditing(null)} />
      ) : (
        <button
          type="button"
          disabled={full}
          onClick={() => setEditing('new')}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-indigo-300 px-3 py-2 text-xs font-semibold text-indigo-600 bg-transparent cursor-pointer hover:bg-indigo-50 disabled:opacity-50 disabled:cursor-default"
        >
          <Plus className="w-3.5 h-3.5" /> {full ? atf('At most {0} videos', PROJECT_MAX_VIDEOS) : at('Add a new video')}
        </button>
      )}
    </section>
  );
}
