// Studio Pipeline: the shared Azure AI gateway per tier — queue, running,
// tokens/requests used in the last minute vs the working budget, 429s.
import { Activity } from 'lucide-react';
import { at, atf } from '../../../i18n/admin';
import type { GatewayTierStats } from '../../../services/adminStudioPipelineService';

const TIER_LABEL: Record<GatewayTierStats['tier'], string> = { main: 'Main (gpt-4o)', mini: 'Mini (gpt-4o-mini)', image: 'Image (gpt-image)' };

function Bar({ used, budget }: { used: number; budget: number | null }) {
  if (!budget) return <div className="text-xs text-gray-400">{at('No limit set')}</div>;
  const pct = Math.min(100, Math.round((used / budget) * 100));
  const tone = pct > 85 ? 'bg-red-500' : pct > 60 ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div>
      <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
        <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1 text-[11px] text-gray-500">
        {used.toLocaleString()} / {budget.toLocaleString()} ({pct}%)
      </div>
    </div>
  );
}

export default function GatewayPanel({ stats }: { stats: GatewayTierStats[] }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
        <Activity className="w-5 h-5 text-indigo-600" /> {at('AI gateway')}
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {stats.map((s) => (
          <div key={s.tier} className="bg-white border border-gray-200 rounded-xl p-4 space-y-3 text-sm">
            <div>
              <div className="font-medium text-gray-900">{TIER_LABEL[s.tier]}</div>
              <div className="text-[11px] text-gray-400 break-all">{s.deployment || at('not configured')}</div>
            </div>
            <div className="flex gap-4 text-xs text-gray-600">
              <span>{atf('Queued: {0}', s.queued)}</span>
              <span>{atf('Running: {0}/{1}', s.running, s.concurrency)}</span>
              <span className={s.rateLimitedLastHour ? 'text-red-600' : ''}>{atf('429 in last hour: {0}', s.rateLimitedLastHour)}</span>
            </div>
            {s.tier === 'image' ? (
              <div>
                <div className="text-xs text-gray-500 mb-1">{at('Requests per minute')}</div>
                <Bar used={s.requestsLastMinute} budget={s.requestBudgetPerMinute} />
              </div>
            ) : (
              <div>
                <div className="text-xs text-gray-500 mb-1">{at('Tokens per minute')}</div>
                <Bar used={s.tokensUsedLastMinute} budget={s.tokenBudgetPerMinute} />
              </div>
            )}
            {s.pausedUntil && <p className="text-xs text-amber-700">{atf('Paused until {0}', new Date(s.pausedUntil).toLocaleTimeString())}</p>}
            {s.lastError && (
              <p className="text-[11px] text-gray-500 break-words">
                {atf('Last error: {0}', s.lastError.kind)} — {s.lastError.message}
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
