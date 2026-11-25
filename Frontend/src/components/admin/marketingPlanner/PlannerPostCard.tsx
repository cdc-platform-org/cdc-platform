// One planned Facebook/Instagram post: media preview by format (./FormatPreview.tsx),
// product link, editable text, hashtags and time, and the approve → copy →
// mark-published flow; brand-kit posts can regenerate their visuals and CMO
// posts can approve their whole campaign.
// Used by pages/admin/marketing-planner.tsx; API in adminMarketingPlannerService.ts.
import { useEffect, useState } from 'react';
import { CalendarCheck, Check, CheckCheck, Copy, ExternalLink, ImagePlay, Info, Lightbulb, ListRestart, Pencil, RefreshCw, Send, Trash2, Undo2, X, Zap } from 'lucide-react';
import { formatTbilisi } from '../../../utils/tbilisiTime';
import { PlannerPost } from '../../../services/adminMarketingPlannerService';
import { at } from '../../../i18n/admin';
import FormatPreview, { FormatBadge } from './FormatPreview';

type Action = 'approve' | 'reject' | 'published' | 'unapprove';

interface Props {
  post: PlannerPost;
  busy: boolean;
  onSave: (id: string, patch: { caption?: string; hashtags?: string[]; scheduledAt?: string }) => Promise<void>;
  onRewrite: (id: string, feedback?: string) => Promise<void>;
  onMove: (id: string, action: Action, reason?: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRegenerate?: (id: string) => Promise<void>;
  onPublishNow?: (id: string) => Promise<void>;
  onRequeue?: (id: string) => Promise<void>;
  onApproveCampaign?: (campaignId: string) => Promise<void>;
}

const PLATFORM: Record<PlannerPost['platform'], { label: string; cls: string }> = {
  FACEBOOK: { label: 'Facebook', cls: 'bg-blue-100 text-blue-800' },
  INSTAGRAM: { label: 'Instagram', cls: 'bg-pink-100 text-pink-800' },
  PINTEREST: { label: 'Pinterest', cls: 'bg-red-100 text-red-800' },
};

const STATUS: Record<PlannerPost['status'], { label: string; cls: string }> = {
  DRAFT: { label: 'დრაფტი', cls: 'bg-gray-100 text-gray-700' },
  APPROVED: { label: 'დადასტურებული', cls: 'bg-emerald-100 text-emerald-800' },
  REJECTED: { label: 'უარყოფილი', cls: 'bg-red-100 text-red-700' },
  PUBLISHED: { label: 'გამოქვეყნდა', cls: 'bg-indigo-100 text-indigo-800' },
};

// Tbilisi is UTC+4 all year; datetime-local inputs carry no zone, so convert by hand.
const toLocalInput = (iso: string) => new Date(new Date(iso).getTime() + 4 * 3_600_000).toISOString().slice(0, 16);
const fromLocalInput = (v: string) => new Date(`${v}:00+04:00`).toISOString();
// Always Tbilisi time, labelled, whatever the browser timezone (utils/tbilisiTime.ts).
const fmt = (iso: string) => formatTbilisi(iso, { weekday: true, year: false });

export default function PlannerPostCard({ post, busy, onSave, onRewrite, onMove, onDelete, onRegenerate, onApproveCampaign, onPublishNow, onRequeue }: Props) {
  const [caption, setCaption] = useState(post.caption);
  const [tags, setTags] = useState(post.hashtags.join(' '));
  const [when, setWhen] = useState(toLocalInput(post.scheduledAt));
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setCaption(post.caption);
    setTags(post.hashtags.join(' '));
    setWhen(toLocalInput(post.scheduledAt));
  }, [post]);

  const parsedTags = tags
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, ''))
    .filter(Boolean);
  const dirty = caption !== post.caption || parsedTags.join(' ') !== post.hashtags.join(' ') || when !== toLocalInput(post.scheduledAt);
  const locked = post.status === 'PUBLISHED';
  const isFb = post.platform === 'FACEBOOK';
  // publishStatus is set on approval only when Meta auto-publishing is configured;
  // null = the manual copy-and-mark-published flow.
  const autoPublish = !!post.publishStatus;
  const canPublishNow = !!onPublishNow && post.status === 'APPROVED' && post.source !== 'CMO' && ['SCHEDULED', 'META_SCHEDULED', 'FAILED'].includes(post.publishStatus ?? '');
  // Marked published by hand while auto-publishing was on: never reached Meta.
  const stuck = !!onRequeue && post.status === 'PUBLISHED' && post.source !== 'CMO' && !post.externalPostId && !post.permalink;
  const platform = PLATFORM[post.platform] ?? PLATFORM.INSTAGRAM;
  const visualsReady = !post.visualsStatus || post.visualsStatus === 'READY';
  const canRegenerate = !!onRegenerate && post.source !== 'CMO' && ['CAROUSEL', 'REEL', 'STORY'].includes(post.mediaType ?? '') && (post.status === 'DRAFT' || post.status === 'REJECTED') && post.visualsStatus !== 'PENDING';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(post.fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('დააკოპირე ტექსტი:', post.fullText);
    }
  };

  const btn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border disabled:opacity-50';

  return (
    <div className="bg-white border border-gray-200 rounded-xl overflow-hidden flex flex-col md:flex-row">
      <FormatPreview post={post} />
      <div className="p-4 flex-1 space-y-3 min-w-0">
        <div className="flex items-center gap-2 flex-wrap text-sm">
          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${platform.cls}`}>{platform.label}</span>
          <FormatBadge type={post.mediaType} />
          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS[post.status].cls}`}>{STATUS[post.status].label}</span>
          {post.source === 'CMO' && <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">{at('CMO campaign')}</span>}
          {post.locale === 'en' && <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">EN</span>}
          <span className="text-gray-600">{fmt(post.scheduledAt)}</span>
          {post.originalCaption && (
            <span className="inline-flex items-center gap-1 text-xs text-amber-700">
              <Pencil className="w-3 h-3" aria-hidden /> შენ ჩაასწორე
            </span>
          )}
        </div>

        <div className="text-sm">
          <a href={post.productUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-700 hover:underline break-all">
            {post.product?.title ?? 'პროდუქტი წაშლილია'} <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" />
          </a>
          {post.angle && (
            <p className="text-gray-500 mt-1 flex items-start gap-1.5">
              <Lightbulb className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" aria-hidden /> {post.angle}
            </p>
          )}
          {post.hookText && post.mediaType === 'REEL' && <p className="text-xs text-gray-500 mt-1">{at('Opening hook card:')} {post.hookText}</p>}
          {post.status === 'REJECTED' && post.rejectionReason && <p className="text-red-600 mt-1">უარის მიზეზი: {post.rejectionReason}</p>}
          {/* Auto-publishing (services/social/): media, schedule, result. */}
          {post.publishStatus === 'SCHEDULED' && <p className="text-xs text-indigo-700 mt-1">ავტომატურად გამოქვეყნდება: {formatTbilisi(post.scheduledAt)}</p>}
          {post.publishStatus === 'META_SCHEDULED' && (
            <p className="text-xs text-indigo-700 mt-1 inline-flex items-center gap-1">
              <CalendarCheck className="w-3.5 h-3.5" aria-hidden /> {at('Scheduled in Meta (visible in Business Suite Planner):')} {formatTbilisi(post.scheduledAt)}
            </p>
          )}
          {post.platform === 'INSTAGRAM' && post.status !== 'PUBLISHED' && (
            <p className="text-xs text-gray-500 mt-1 flex items-start gap-1">
              <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" aria-hidden /> {at("Instagram posts do not appear in Meta's Planner; our system publishes them on time.")}
            </p>
          )}
          {stuck && <p className="text-xs text-amber-700 mt-1">{at('Marked as published by hand, but it never reached Meta. Put it back in the queue to publish it.')}</p>}
          {post.publishStatus === 'PUBLISHING' && <p className="text-xs text-indigo-700 mt-1">ქვეყნდება…</p>}
          {post.publishStatus === 'FAILED' && <p className="text-xs text-red-600 mt-1 break-words">გამოქვეყნება ვერ მოხერხდა: {post.publishError}</p>}
          {post.publishStatus === 'SCHEDULED' && post.publishError && (post.publishAttempts ?? 0) > 0 && <p className="text-xs text-amber-700 mt-1 break-words">წინა ცდა ვერ მოხერხდა, თავიდან სცდის: {post.publishError}</p>}
          {(post.publishStatus === 'META_SCHEDULED' || (post.publishStatus === 'SCHEDULED' && !(post.publishAttempts ?? 0))) && post.publishError && <p className="text-xs text-amber-700 mt-1 break-words">{post.publishError}</p>}
          {post.permalink && (
            <a href={post.permalink} target="_blank" rel="noreferrer" className="text-xs inline-flex items-center gap-1 text-indigo-700 hover:underline mt-1">
              გამოქვეყნებული პოსტი <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {post.warning && <p className="text-xs text-amber-700 mt-1 break-words">{post.warning}</p>}
        </div>

        <textarea
          rows={8}
          disabled={locked}
          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm leading-relaxed disabled:bg-gray-50"
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
        />
        <p className="text-xs text-gray-500">
          {isFb ? 'ტექსტის ბოლოს ავტომატურად დაემატება პროდუქტის ლინკი.' : 'Instagram-ზე ლინკი არ იხსნება — ბოლოს დაემატება „ლინკი ბიოშია“. ბიოში ან Story-ს სტიკერში ჩასვი:'}{' '}
          {!isFb && <span className="font-mono break-all">{post.productUrl}</span>}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-xs text-gray-600">
            ჰეშთეგები
            <input disabled={locked} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm" value={tags} onChange={(e) => setTags(e.target.value)} />
          </label>
          <label className="text-xs text-gray-600">
            დრო (თბილისი)
            <input
              type="datetime-local"
              disabled={locked}
              className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {dirty && !locked && (
            <button
              type="button"
              disabled={busy}
              className={`${btn} bg-indigo-600 text-white border-indigo-600`}
              onClick={() => onSave(post.id, { caption, hashtags: parsedTags, scheduledAt: fromLocalInput(when) })}
            >
              <Check className="w-4 h-4" /> ცვლილებების შენახვა
            </button>
          )}
          {(post.status === 'DRAFT' || post.status === 'REJECTED') && (
            <button
              type="button"
              disabled={busy || dirty || !visualsReady}
              title={visualsReady ? undefined : at('Visuals must be ready before approval.')}
              className={`${btn} bg-emerald-600 text-white border-emerald-600`}
              onClick={() => onMove(post.id, 'approve')}
            >
              <Check className="w-4 h-4" /> დადასტურება
            </button>
          )}
          {post.source === 'CMO' && post.campaignId && post.status === 'DRAFT' && onApproveCampaign && (
            <button
              type="button"
              disabled={busy || dirty}
              className={`${btn} border-emerald-300 text-emerald-800`}
              onClick={() => window.confirm(at('Approve every draft post of this campaign? Each will be published at its own time.')) && onApproveCampaign(post.campaignId!)}
            >
              <CheckCheck className="w-4 h-4" /> {at('Approve whole campaign')}
            </button>
          )}
          {canRegenerate && (
            <button type="button" disabled={busy} className={`${btn} border-gray-300 text-gray-700`} onClick={() => onRegenerate!(post.id)}>
              <ImagePlay className="w-4 h-4" /> {at('Regenerate visuals')}
            </button>
          )}
          {post.status === 'DRAFT' && (
            <button
              type="button"
              disabled={busy || dirty}
              className={`${btn} border-gray-300 text-gray-700`}
              onClick={() => {
                const fb = window.prompt('რა შევცვალო? (არასავალდებულო)');
                if (fb !== null) onRewrite(post.id, fb.trim() || undefined);
              }}
            >
              <RefreshCw className="w-4 h-4" /> თავიდან დაწერა
            </button>
          )}
          {(post.status === 'DRAFT' || post.status === 'APPROVED') && (
            <button
              type="button"
              disabled={busy}
              className={`${btn} border-red-200 text-red-700`}
              onClick={() => {
                const reason = window.prompt('რატომ არ გამოდგება? (აგენტი ამას გაითვალისწინებს)');
                if (reason !== null) onMove(post.id, 'reject', reason.trim() || undefined);
              }}
            >
              <X className="w-4 h-4" /> უარყოფა
            </button>
          )}
          {post.status === 'APPROVED' && (
            <>
              <button type="button" className={`${btn} border-gray-300 text-gray-700`} onClick={copy}>
                <Copy className="w-4 h-4" /> {copied ? 'დაკოპირდა' : 'ტექსტის კოპირება'}
              </button>
              {canPublishNow && (
                <button
                  type="button"
                  disabled={busy || dirty}
                  className={`${btn} bg-indigo-600 text-white border-indigo-600`}
                  onClick={() => window.confirm(at('Publish this post now? It goes out within 5 minutes.')) && onPublishNow!(post.id)}
                >
                  <Zap className="w-4 h-4" /> {at('Publish now')}
                </button>
              )}
              {/* Manual flow only: with auto-publishing this would stop the scheduler and the post would never reach Meta. */}
              {!autoPublish && (
                <button type="button" disabled={busy} className={`${btn} border-gray-300 text-gray-700`} onClick={() => onMove(post.id, 'published')}>
                  <Send className="w-4 h-4" /> {at('Already published by hand')}
                </button>
              )}
              <button type="button" disabled={busy} className={`${btn} border-gray-300 text-gray-700`} onClick={() => onMove(post.id, 'unapprove')}>
                <Undo2 className="w-4 h-4" /> დრაფტში დაბრუნება
              </button>
            </>
          )}
          {stuck && (
            <button
              type="button"
              disabled={busy}
              className={`${btn} bg-amber-600 text-white border-amber-600`}
              onClick={() => window.confirm(at('Put this post back in the publishing queue? If its time has passed it is published within 5 minutes.')) && onRequeue!(post.id)}
            >
              <ListRestart className="w-4 h-4" /> {at('Back to the queue')}
            </button>
          )}
          {!locked && (
            <button
              type="button"
              disabled={busy}
              className={`${btn} border-gray-200 text-gray-500 ml-auto`}
              onClick={() => window.confirm('წავშალო ეს პოსტი?') && onDelete(post.id)}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
