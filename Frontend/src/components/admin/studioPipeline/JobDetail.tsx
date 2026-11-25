// Studio Pipeline: one job — a row per product with its four step chips
// (Design, CDC store, Etsy, Social), cost, product link, errors, and the
// final report. Used by pages/admin/studio-pipeline.tsx.
import Link from 'next/link';
import { useState } from 'react';
import { Ban, Download, ExternalLink, Upload } from 'lucide-react';
import { getStudioPortal, publishToEtsy, regenerateStudioPortal, setPortalUnlock, StudioPortal } from '../../../services/adminStudioPipelineService';
import { adminLocale, at, atf } from '../../../i18n/admin';
import type { PipelineJob } from '../../../services/adminStudioPipelineService';
import { isJobActive, JobStatusChip, StepChip } from './StatusChip';

const usd = (v: number | undefined) => (typeof v === 'number' ? `$${v.toFixed(2)}` : null);

interface Props {
  job: PipelineJob;
  canSeeMoney: boolean;
  onCancel: (id: string) => void;
}

export default function JobDetail({ job, canSeeMoney, onCancel }: Props) {
  const items = job.items ?? [];
  const report = job.report;
  return (
    <section className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <JobStatusChip status={job.status} />
            <span className="text-xs text-gray-500">{new Date(job.createdAt).toLocaleString(adminLocale())}</span>
            <span className="text-xs text-gray-400">{job.source}</span>
          </div>
          <p className="mt-2 text-sm text-gray-900 break-words">{job.command}</p>
          <p className="text-xs text-gray-500">
            {job.plan.theme.ka} · {job.plan.theme.en}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {canSeeMoney && usd(job.costUsd) && (
            <div className="text-right">
              <div className="text-xs text-gray-500">{at('Total cost')}</div>
              <div className="font-semibold">{usd(job.costUsd)}</div>
            </div>
          )}
          {isJobActive(job.status) && (
            <button
              type="button"
              onClick={() => onCancel(job.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50"
            >
              <Ban className="w-4 h-4" /> {at('Cancel')}
            </button>
          )}
        </div>
      </div>

      <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
        {items.map((item) => {
          const error = item.steps?.store?.error || item.steps?.design?.error;
          return (
            <li key={item.id} className="p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-gray-800">{atf('Product {0}', item.index + 1)}</span>
                <div className="flex items-center gap-3 text-sm">
                  {canSeeMoney && usd(item.costUsd) && <span className="text-gray-600">{usd(item.costUsd)}</span>}
                  {item.productId && (
                    <Link href="/admin/products" className="inline-flex items-center gap-1 text-indigo-600 hover:underline">
                      <ExternalLink className="w-3.5 h-3.5" /> {at('Open in products')}
                    </Link>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <StepChip step={at('Design')} status={item.designStatus} />
                <StepChip step={at('CDC store')} status={item.storeStatus} />
                <StepChip step="Etsy" status={item.etsyStatus} />
                <StepChip step={at('Social')} status={item.socialStatus} />
                {item.videoStatus && item.videoStatus !== 'NOT_ENABLED' && <StepChip step={at('Video')} status={item.videoStatus} />}
              </div>
              {(item.videoSquareUrl || item.videoPortraitUrl) && (
                <div className="flex flex-wrap items-start gap-3">
                  <video src={item.videoSquareUrl ?? item.videoPortraitUrl ?? undefined} controls muted playsInline preload="metadata" className="w-48 rounded-lg border border-gray-200 bg-black" />
                  <div className="flex flex-col gap-1.5 text-sm">
                    {item.videoSquareUrl && (
                      <a href={item.videoSquareUrl} download className="inline-flex items-center gap-1 text-indigo-600 hover:underline">
                        <Download className="w-3.5 h-3.5" /> {at('Download video 1080×1080')}
                      </a>
                    )}
                    {item.videoPortraitUrl && (
                      <a href={item.videoPortraitUrl} download className="inline-flex items-center gap-1 text-indigo-600 hover:underline">
                        <Download className="w-3.5 h-3.5" /> {at('Download video 1080×1350')}
                      </a>
                    )}
                    <span className="text-xs text-gray-400">{at('For Etsy and social posts. No sound.')}</span>
                  </div>
                </div>
              )}
              {item.videoStatus === 'FAILED' && item.videoError && <p className="text-xs text-amber-700">{atf('Video failed: {0}', item.videoError)}</p>}
              {item.productId && <p className="text-[11px] text-gray-400 break-all">ID: {item.productId}</p>}
              {error && <p className="text-xs text-red-600 break-words">{error}</p>}
              {item.productId && <EtsyRow productId={item.productId} etsy={item.steps?.etsy} running={item.etsyStatus === 'RUNNING'} />}
              {!!item.socialPosts?.length && <SocialRow posts={item.socialPosts} />}
              {item.status === 'QA_FAILED' && <JobStatusChip status="QA_FAILED" />}
              {!!item.steps?.qa?.length && (
                <details className="text-xs text-gray-600">
                  <summary className="cursor-pointer text-gray-500">
                    {atf('Quality checks: {0} passed, {1} failed', item.steps.qa.filter((v) => v.ok).length, item.steps.qa.filter((v) => !v.ok).length)}
                  </summary>
                  <ul className="mt-1 space-y-0.5">
                    {item.steps.qa
                      .filter((v) => !v.ok)
                      .map((v, i) => (
                        <li key={i}>
                          {v.kind} #{v.attempt}: {v.problems.join('; ')}
                        </li>
                      ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>

      {report && (
        <div className="rounded-lg bg-gray-50 border border-gray-100 p-3 text-sm space-y-1">
          <div className="font-medium text-gray-900">{at('Report')}</div>
          <p className="text-gray-700">
            {atf('Created {0} of {1} products. Failed: {2}. Cancelled: {3}.', report.created, report.total, report.failed, report.cancelled)}
            {canSeeMoney && typeof report.totalCostUsd === 'number' && ` ${atf('Cost: {0}', usd(report.totalCostUsd))}`}
          </p>
          {report.stoppedReason && <p className="text-amber-700">{report.stoppedReason}</p>}
          {report.created > 0 && <p className="text-gray-500 text-xs">{at('New products are PENDING — approve them on the products page.')}</p>}
        </div>
      )}
      {job.error && !report?.failures.length && <p className="text-sm text-red-600">{job.error}</p>}
    </section>
  );
}

// Per-product Etsy action: create/update the Etsy DRAFT, then the editor link.
function EtsyRow({ productId, etsy, running }: { productId: string; etsy?: { editUrl?: string; error?: string; warnings?: string[]; portal?: boolean; priceUsd?: number }; running: boolean }) {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [portal, setPortal] = useState<StudioPortal | null | undefined>(undefined);
  const send = async (rebuild = false) => {
    setError(null);
    try {
      await publishToEtsy(productId, rebuild);
      setSent(true);
    } catch (err) {
      setError((err as { response?: { data?: { message?: string } } })?.response?.data?.message || at('Could not start the Etsy upload.'));
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs">
      <button type="button" onClick={() => send(false)} disabled={running || sent} className="inline-flex items-center gap-1 rounded-md border border-orange-200 px-2 py-1 text-orange-700 hover:bg-orange-50 disabled:opacity-50">
        <Upload className="w-3.5 h-3.5" /> {etsy?.editUrl ? at('Update Etsy draft') : at('Upload to Etsy')}
      </button>
      <button type="button" onClick={() => send(true)} disabled={running || sent} title={at('Rebuilds the English-only Etsy images/files, then re-uploads the draft')} className="inline-flex items-center gap-1 rounded-md border border-orange-200 px-2 py-1 text-orange-700 hover:bg-orange-50 disabled:opacity-50">
        <Upload className="w-3.5 h-3.5" /> {at('Rebuild English Etsy draft')}
      </button>
      {typeof etsy?.priceUsd === 'number' && <span className="text-gray-500">${etsy.priceUsd.toFixed(2)}</span>}
      {portal === undefined ? (
        <button type="button" onClick={async () => setPortal(await getStudioPortal(productId).catch(() => null))} className="text-indigo-600 hover:underline">
          {at('Download portal')}
        </button>
      ) : portal ? (
        <span className="inline-flex flex-wrap items-center gap-2">
          {portal.url && (
            <a href={portal.url} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline break-all">
              {at('Open portal')}
            </a>
          )}
          <label className="inline-flex items-center gap-1">
            <input
              type="checkbox"
              checked={portal.requireOrderUnlock}
              onChange={async (e) => {
                await setPortalUnlock(portal.pageId, e.target.checked);
                setPortal({ ...portal, requireOrderUnlock: e.target.checked });
              }}
            />
            {at('Require Etsy order number')}
          </label>
          <button
            type="button"
            className="text-gray-600 hover:underline"
            onClick={async () => {
              if (!window.confirm(at('Make a new portal link? The old link stops working; re-upload the Etsy draft afterwards.'))) return;
              setPortal({ ...portal, url: await regenerateStudioPortal(portal.pageId) });
            }}
          >
            {at('New link')}
          </button>
        </span>
      ) : (
        <span className="text-gray-400">{at('No portal yet')}</span>
      )}
      {(sent || running) && <span className="text-gray-500">{at('Uploading to Etsy…')}</span>}
      {etsy?.editUrl && (
        <a href={etsy.editUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-orange-700 hover:underline">
          <ExternalLink className="w-3.5 h-3.5" /> {at('Open Etsy draft')}
        </a>
      )}
      {etsy?.error && <span className="text-red-600 break-words">{etsy.error}</span>}
      {etsy?.warnings?.map((w) => (
        <span key={w} className="text-amber-700">
          {w}
        </span>
      ))}
      {error && <span className="text-red-600">{error}</span>}
    </div>
  );
}

// Per-product social posts (FB / IG; approved in the marketing planner) plus
// a Pinterest / TikTok "pack": caption to copy + the preview video to download.
function SocialRow({ posts }: { posts: NonNullable<PipelineJob['items']>[number]['socialPosts'] }) {
  const list = posts ?? [];
  const [copied, setCopied] = useState(false);
  const reel = list.find((p) => p.videoUrl);
  const caption = list.find((p) => p.platform === 'INSTAGRAM')?.caption ?? list[0]?.caption ?? '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  const label = (p: (typeof list)[number]) =>
    p.status === 'PUBLISHED' ? at('Published') : p.publishStatus === 'FAILED' ? at('Failed') : p.publishStatus === 'SCHEDULED' ? at('Scheduled') : p.status === 'APPROVED' ? at('Approved') : p.status === 'REJECTED' ? at('Rejected') : at('Waiting for approval');
  return (
    <div className="space-y-1 text-xs">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {list.map((p) => (
          <span key={p.id} className="text-gray-600">
            {p.platform === 'FACEBOOK' ? 'Facebook' : 'Instagram'} {p.mediaType === 'REEL' ? 'Reel' : p.mediaType === 'CAROUSEL' ? at('carousel') : ''}: <b>{label(p)}</b>
            {p.permalink && (
              <a href={p.permalink} target="_blank" rel="noopener noreferrer" className="ml-1 text-indigo-600 hover:underline">
                {at('open')}
              </a>
            )}
            {p.publishError && <span className="ml-1 text-red-600">{p.publishError}</span>}
          </span>
        ))}
        <Link href="/admin/marketing-planner" className="text-indigo-600 hover:underline">
          {at('Approve in the marketing planner')}
        </Link>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-gray-500">
        <span>Pinterest / TikTok:</span>
        <button type="button" onClick={copy} className="text-indigo-600 hover:underline">
          {copied ? at('Copied') : at('Copy caption')}
        </button>
        {reel?.videoUrl && (
          <a href={reel.videoUrl} download className="text-indigo-600 hover:underline">
            {at('Download video')}
          </a>
        )}
      </div>
    </div>
  );
}
