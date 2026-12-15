// "Rules and how to use" for an AI tool: what works, limits (incl. the free
// trial cap from /api/digital-tools/catalog) and what will not work, plus the
// admin's optional video instruction (Tool Catalog CMS, instructionVideoUrl).
// Data: src/content/aiToolRules (keyed by Digital Tool key, 9 locales).
//   variant="full"    — section on the tool's paywall / detail page
//   variant="compact" — collapsible box right next to an upload or input field
// A tool without a rules entry and without a video renders nothing.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { CheckCircle2, ChevronDown, Gauge, Info, PlayCircle, X, XCircle } from 'lucide-react';
import VideoEmbed, { parseVideoUrl } from '../shared/VideoEmbed';
import { useToolRules } from '../../content/aiToolRules';
import { useAiToolsCopy } from '../../content/aiTools';
import { getSiteContent } from '../../services/siteContentService';
import { getAiToolSubscriptionCatalog, type AiToolCatalogEntry } from '../../services/aiToolSubscriptionService';
import type { ToolCatalogContent } from '../../types/siteContent';
import { TIME_ONLY_TRIAL_TOOLS } from './paywall/toolMeta';

// One fetch of the CMS tool list per page load, shared by every rules box.
let catalogContentPromise: Promise<ToolCatalogContent | null> | null = null;
function loadToolCatalogContent(): Promise<ToolCatalogContent | null> {
  if (!catalogContentPromise) {
    catalogContentPromise = getSiteContent<ToolCatalogContent>('tool-catalog')
      .then(row => row?.content ?? null)
      .catch(() => { catalogContentPromise = null; return null; });
  }
  return catalogContentPromise;
}

/** https-only, and a host VideoEmbed can actually play (YouTube, Vimeo, Bunny, .mp4). */
export function playableInstructionVideo(url: string | undefined): string | null {
  const value = url?.trim();
  if (!value || !value.startsWith('https://') || !parseVideoUrl(value)) return null;
  return value;
}

export function useInstructionVideo(toolKey: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    loadToolCatalogContent().then(content => {
      if (!active) return;
      const entry = content?.tools?.find(tool => tool.slug === toolKey);
      setUrl(playableInstructionVideo(entry?.instructionVideoUrl));
    });
    return () => { active = false; };
  }, [toolKey]);
  return url;
}

function useTrialRule(toolKey: string): AiToolCatalogEntry['trial'] {
  const [trial, setTrial] = useState<AiToolCatalogEntry['trial']>(null);
  useEffect(() => {
    let active = true;
    getAiToolSubscriptionCatalog().then(list => { if (active) setTrial(list.find(t => t.key === toolKey)?.trial ?? null); }).catch(() => {});
    return () => { active = false; };
  }, [toolKey]);
  return trial;
}

function RuleList({ items, tone, dark = false }: { items: string[]; tone: 'ok' | 'limit' | 'no'; dark?: boolean }) {
  const Icon = tone === 'ok' ? CheckCircle2 : tone === 'no' ? XCircle : Gauge;
  // Literal class names so Tailwind keeps them; `dark` = always-dark panel.
  const color = dark
    ? (tone === 'ok' ? 'text-emerald-400' : tone === 'no' ? 'text-red-400' : 'text-amber-400')
    : (tone === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : tone === 'no' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400');
  return (
    <ul className="grid gap-1.5">
      {items.map(item => (
        <li key={item} className={`flex items-start gap-2 text-sm leading-snug ${dark ? 'text-slate-200' : 'text-cdc-ink'}`}>
          <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${color}`} aria-hidden />{item}
        </li>
      ))}
    </ul>
  );
}

/** `dark`: the box sits inside an always-dark panel (homepage Smart Reader). */
export default function ToolUsageRules({ toolKey, variant = 'full', className = '', dark = false }: { toolKey: string; variant?: 'full' | 'compact'; className?: string; dark?: boolean }) {
  const router = useRouter();
  const rules = useToolRules(router.locale);
  const copy = useAiToolsCopy(router.locale);
  const video = useInstructionVideo(toolKey);
  const trial = useTrialRule(toolKey);
  const [open, setOpen] = useState(false);
  const [showVideo, setShowVideo] = useState(false);

  const set = rules?.tools[toolKey];
  if (!rules || (!set && !video)) return null;
  const t = rules.ui;
  const trialAmount = trial && copy && !TIME_ONLY_TRIAL_TOOLS.has(toolKey) ? copy.units[trial.unit](trial.cap) : '';
  const limits = [...(set?.limits ?? []), ...(trial ? [t.trialLine(trial.days, trialAmount)] : [])];

  const videoButton = video && (
    <button type="button" onClick={() => setShowVideo(v => !v)} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-cdc-border bg-cdc-surface px-3 py-2 text-xs font-bold text-cdc-primary-ink hover:bg-cdc-primary-soft" data-testid="tool-video-button">
      {showVideo ? <X className="w-4 h-4" aria-hidden /> : <PlayCircle className="w-4 h-4" aria-hidden />}{showVideo ? t.closeVideo : t.watchVideo}
    </button>
  );
  const player = video && showVideo && <div className="mt-3 max-w-2xl"><VideoEmbed url={video} title={t.watchVideo} /></div>;
  const lists = set && (
    <div className="grid gap-4 md:grid-cols-3">
      <div><p className={`mb-2 text-xs font-black uppercase tracking-wider ${dark ? 'text-slate-400' : 'text-cdc-muted'}`}>{t.accepts}</p><RuleList items={set.accepts} tone="ok" dark={dark} /></div>
      <div><p className={`mb-2 text-xs font-black uppercase tracking-wider ${dark ? 'text-slate-400' : 'text-cdc-muted'}`}>{t.limits}</p><RuleList items={limits} tone="limit" dark={dark} /></div>
      <div><p className={`mb-2 text-xs font-black uppercase tracking-wider ${dark ? 'text-slate-400' : 'text-cdc-muted'}`}>{t.wontWork}</p><RuleList items={set.wontWork} tone="no" dark={dark} /></div>
    </div>
  );

  if (variant === 'compact') {
    return (
      <div className={`rounded-xl border px-3 py-2 no-print ${dark ? 'border-white/10 bg-white/5 text-slate-100' : 'border-cdc-border bg-cdc-bg/60'} ${className}`} data-testid={`tool-rules-compact-${toolKey}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {set ? (
            <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} className={`inline-flex min-h-[44px] w-full items-center gap-1.5 text-left text-xs font-bold ${dark ? 'text-slate-100' : 'text-cdc-ink'}`}>
              <Info className="w-4 h-4 text-cdc-primary-ink" aria-hidden />{open ? t.hideRules : t.showRules}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
            </button>
          ) : <span />}
          {videoButton}
        </div>
        {open && <div className="mt-3">{lists}</div>}
        {player}
      </div>
    );
  }

  return (
    <section className={`rounded-card border border-cdc-border bg-cdc-surface p-5 md:p-6 shadow-card ${className}`} data-testid={`tool-rules-${toolKey}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-cdc-ink"><Info className="w-5 h-5 text-cdc-primary-ink" aria-hidden />{t.title}</h2>
        {videoButton}
      </div>
      {player && <div className="mb-4">{player}</div>}
      {lists}
    </section>
  );
}
