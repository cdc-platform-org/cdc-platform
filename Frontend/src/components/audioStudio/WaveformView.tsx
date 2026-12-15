/**
 * The waveform: wavesurfer.js used as a RENDERER only (pre-computed peaks + duration, no media element playback), with the
 * regions plugin for the selection and the timeline plugin for the time ruler. Playback is the Web Audio player
 * (engine/player.ts); the playhead here is our own thin line that follows `getPosition()` on every animation frame.
 * wavesurfer is loaded lazily (dynamic import), so the page itself stays light. Not here: any editing logic.
 */
import { useEffect, useRef } from 'react';
import type WaveSurfer from 'wavesurfer.js';
import type RegionsPlugin from 'wavesurfer.js/plugins/regions';
import { MIN_SELECTION_SEC } from './engine/types';
import type { Selection } from './hooks/useAudioStudio';

interface Props {
  peaks: Float32Array[];
  duration: number;
  /** Zoom in pixels per second; 0 = fit the whole track in the width. */
  zoom: number;
  selection: Selection | null;
  playing: boolean;
  position: number;
  getPosition: () => number;
  onSeek: (seconds: number) => void;
  onSelect: (selection: Selection | null) => void;
  ariaLabel: string;
}

const REGION_COLOR = 'rgba(124, 58, 237, 0.22)';

export default function WaveformView({ peaks, duration, zoom, selection, playing, position, getPosition, onSeek, onSelect, ariaLabel }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const surfer = useRef<WaveSurfer | null>(null);
  const playhead = useRef<HTMLDivElement | null>(null);
  const regions = useRef<ReturnType<typeof RegionsPlugin.create> | null>(null);
  // The latest callbacks / values, read by wavesurfer's long-lived event handlers.
  const live = useRef({ onSeek, onSelect, selection, zoom, duration });
  live.current = { onSeek, onSelect, selection, zoom, duration };

  // (Re)build the waveform when the audio changes (load, trim, cut, undo, redo).
  useEffect(() => {
    const container = host.current;
    if (!container || !peaks.length || duration <= 0) return;
    let cancelled = false;
    let instance: WaveSurfer | null = null;
    (async () => {
      const [{ default: WaveSurferClass }, { default: RegionsPlugin }, { default: TimelinePlugin }] = await Promise.all([
        import('wavesurfer.js'),
        import('wavesurfer.js/plugins/regions'),
        import('wavesurfer.js/plugins/timeline'),
      ]);
      if (cancelled) return;
      const regionsPlugin = RegionsPlugin.create();
      instance = WaveSurferClass.create({
        container,
        height: 150,
        waveColor: '#8b5cf6',
        progressColor: '#8b5cf6',
        cursorWidth: 0,
        barWidth: 2,
        barGap: 1,
        barRadius: 2,
        normalize: true,
        peaks,
        duration,
        minPxPerSec: live.current.zoom,
        hideScrollbar: false,
        autoScroll: false,
        plugins: [regionsPlugin, TimelinePlugin.create({ height: 18, style: { fontSize: '10px', color: '#64748b' } })],
      });
      surfer.current = instance;
      regions.current = regionsPlugin;

      // Our own playhead lives inside wavesurfer's scrolling wrapper, so it scrolls and zooms with the waveform.
      const line = document.createElement('div');
      line.style.cssText = 'position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:#06b6d4;pointer-events:none;z-index:5;left:0';
      instance.getWrapper().appendChild(line);
      playhead.current = line;

      instance.on('interaction', (time) => live.current.onSeek(time));
      regionsPlugin.enableDragSelection({ color: REGION_COLOR });
      regionsPlugin.on('region-created', (region) => {
        // Only one selection at a time: a newly dragged region replaces the old one.
        regionsPlugin.getRegions().forEach((other) => { if (other !== region) other.remove(); });
        if (region.end - region.start >= MIN_SELECTION_SEC) live.current.onSelect({ start: region.start, end: region.end });
        else region.remove();
      });
      regionsPlugin.on('region-updated', (region) => live.current.onSelect({ start: region.start, end: region.end }));
      const sel = live.current.selection;
      if (sel) regionsPlugin.addRegion({ start: sel.start, end: sel.end, color: REGION_COLOR, drag: true, resize: true });
    })();
    return () => {
      cancelled = true;
      playhead.current = null;
      regions.current = null;
      surfer.current = null;
      instance?.destroy();
    };
  }, [peaks, duration]);

  useEffect(() => { surfer.current?.zoom(zoom); }, [zoom]);

  // The selection changed from outside (select all, clear, trim, cut): mirror it in the regions plugin.
  useEffect(() => {
    const plugin = regions.current;
    if (!plugin) return;
    const existing = plugin.getRegions();
    if (!selection) { existing.forEach((region) => region.remove()); return; }
    const current = existing[0];
    if (current && Math.abs(current.start - selection.start) < 1e-3 && Math.abs(current.end - selection.end) < 1e-3) return;
    existing.forEach((region) => region.remove());
    plugin.addRegion({ start: selection.start, end: selection.end, color: REGION_COLOR, drag: true, resize: true });
  }, [selection]);

  // Playhead: smooth while playing (animation frames), exact when stopped / after a seek.
  useEffect(() => {
    const place = (seconds: number) => {
      const line = playhead.current;
      if (!line || duration <= 0) return;
      line.style.left = `${Math.min(100, Math.max(0, (seconds / duration) * 100))}%`;
    };
    if (!playing) { place(position); return; }
    let frame = 0;
    const tick = () => {
      const seconds = getPosition();
      place(seconds);
      const view = surfer.current;
      const pxPerSec = live.current.zoom;
      if (view && pxPerSec > 0) {
        // Keep the playhead in view while zoomed in: page the view when the line leaves it.
        const scroller = view.getWrapper().parentElement;
        if (scroller) {
          const x = seconds * pxPerSec;
          if (x < scroller.scrollLeft || x > scroller.scrollLeft + scroller.clientWidth) view.setScrollTime(Math.max(0, seconds - 0.05 * (scroller.clientWidth / pxPerSec)));
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, position, duration, getPosition]);

  return (
    <div
      ref={host}
      role="img"
      aria-label={ariaLabel}
      data-testid="waveform"
      className="w-full rounded-xl border border-cdc-border bg-cdc-bg overflow-hidden touch-pan-x select-none"
      style={{ minHeight: 170 }}
    />
  );
}
