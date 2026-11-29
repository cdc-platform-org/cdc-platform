// Admin "Traffic" tab (pages/admin/analytics.tsx): visitors, page views,
// clicks, which courses get looked at / clicked / enrolled, where visitors
// come from, page-to-page flows and per-session action trails. Data comes
// from the self-hosted tracker (Backend services/analytics). Flows and
// session trails only cover visitors who accepted analytics cookies.
import { useEffect, useState } from 'react';
import { Users, Eye, MousePointerClick, UserCheck } from 'lucide-react';
import {
  getTrafficReport, getTrafficSessions, getTrafficSessionTrail,
  TrafficReport, TrafficSession, TrafficTrailEvent,
} from '../../../services/adminAnalyticsService';
import { at } from '../../../i18n/admin';

const CARD = 'bg-white/90 dark:bg-slate-900/70 backdrop-blur-md border border-gray-200/80 dark:border-white/10 shadow-md shadow-slate-200/40 dark:shadow-none rounded-xl';
const TH = 'px-5 py-3 text-left text-xs text-gray-500 dark:text-slate-400 uppercase tracking-wider';
const TD = 'px-5 py-3';

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className={`${CARD} p-5 flex items-center gap-4`}>
      <span className="w-10 h-10 rounded-xl bg-cyan-50 dark:bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 flex items-center justify-center">{icon}</span>
      <div>
        <p className="text-xs font-medium text-gray-500 dark:text-slate-400">{label}</p>
        <p className="text-2xl font-black text-gray-900 dark:text-white">{value.toLocaleString()}</p>
      </div>
    </div>
  );
}

function Table({ title, head, rows, empty }: { title: string; head: string[]; rows: React.ReactNode[][]; empty: string }) {
  return (
    <div className={`${CARD} overflow-x-auto`}>
      <h3 className="font-semibold text-sm text-gray-900 dark:text-white px-5 pt-5">{title}</h3>
      <table className="w-full text-sm mt-3">
        <thead><tr className="border-b border-gray-200 dark:border-slate-800">{head.map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={head.length} className="px-5 py-6 text-center text-gray-400 dark:text-slate-500">{empty}</td></tr>
          ) : rows.map((r, i) => (
            <tr key={i} className="border-b border-gray-100 dark:border-slate-800 last:border-0 text-gray-900 dark:text-slate-200">
              {r.map((c, j) => <td key={j} className={`${TD} ${j === 0 ? 'break-all' : ''}`}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DailyChart({ data }: { data: TrafficReport['daily'] }) {
  const max = Math.max(...data.map((d) => d.pageViews), 1);
  return (
    <div className={`${CARD} p-5`}>
      <h3 className="font-semibold text-sm text-gray-900 dark:text-white mb-4">{at('Visitors and page views per day')}</h3>
      {data.length === 0 ? (
        <p className="text-sm text-gray-400 dark:text-slate-500">{at('No traffic recorded yet.')}</p>
      ) : (
        <div className="flex items-end gap-1 h-40">
          {data.map((d) => (
            <div key={d.day} className="flex-1 flex flex-col items-center justify-end gap-1 min-w-0" title={`${d.day}: ${d.visitors} / ${d.pageViews}`}>
              <div className="w-full bg-gradient-to-t from-cyan-500 to-purple-500 rounded-t" style={{ height: `${Math.max(4, (d.pageViews / max) * 100)}%` }} />
              <span className="text-[9px] text-gray-400 dark:text-slate-500">{d.day.slice(5)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SessionsPanel({ days }: { days: number }) {
  const [email, setEmail] = useState('');
  const [sessions, setSessions] = useState<TrafficSession[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [trail, setTrail] = useState<TrafficTrailEvent[]>([]);

  const load = (mail?: string) => getTrafficSessions(days, mail || undefined).then(setSessions).catch(() => setSessions([]));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  const toggle = async (id: string) => {
    if (open === id) { setOpen(null); return; }
    setOpen(id);
    setTrail(await getTrafficSessionTrail(id).catch(() => []));
  };

  return (
    <div className={`${CARD} p-5`}>
      <h3 className="font-semibold text-sm text-gray-900 dark:text-white">{at('User sessions and actions')}</h3>
      <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">{at('Only visitors who accepted analytics cookies appear here.')}</p>
      <form className="flex gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); void load(email.trim().toLowerCase()); }}>
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder={at('Filter by user email')} type="email"
          className="flex-1 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-gray-900 dark:text-white" />
        <button type="submit" className="rounded-lg bg-cyan-600 text-white px-4 py-2 text-sm font-semibold hover:bg-cyan-700">{at('Search')}</button>
      </form>
      <div className="mt-4 space-y-2">
        {sessions.length === 0 && <p className="text-sm text-gray-400 dark:text-slate-500">{at('No sessions yet.')}</p>}
        {sessions.map((s) => (
          <div key={s.sessionId} className="border border-gray-200 dark:border-slate-800 rounded-lg">
            <button type="button" onClick={() => void toggle(s.sessionId)} className="w-full text-left px-4 py-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-900 dark:text-slate-200">
              <span className="font-semibold">{s.user?.email ?? at('Anonymous visitor')}</span>
              <span>{new Date(s.last).toLocaleString()}</span>
              <span>{s.events} {at('actions')}</span>
              <span className="text-gray-500 dark:text-slate-400">{s.device ?? ''} · {s.entry}</span>
            </button>
            {open === s.sessionId && (
              <ol className="px-4 pb-3 space-y-1 text-xs text-gray-700 dark:text-slate-300 border-t border-gray-100 dark:border-slate-800 pt-2">
                {trail.map((t, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="text-gray-400 dark:text-slate-500 shrink-0">{new Date(t.createdAt).toLocaleTimeString()}</span>
                    <span className="shrink-0 font-semibold">{t.type === 'click' ? at('Click') : at('Page view')}</span>
                    <span className="break-all">{t.type === 'click' ? `${t.path} → ${t.target ?? ''}` : t.path}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function TrafficPanel() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<TrafficReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setData(null);
    setFailed(false);
    getTrafficReport(days).then(setData).catch(() => setFailed(true));
  }, [days]);

  return (
    <div className="space-y-8">
      <div className="flex gap-2">
        {[1, 7, 30, 90].map((d) => (
          <button key={d} type="button" onClick={() => setDays(d)}
            className={`px-4 py-1.5 rounded-full text-sm font-semibold border ${days === d ? 'bg-cyan-600 text-white border-cyan-600' : 'border-gray-300 dark:border-slate-700 text-gray-700 dark:text-slate-300'}`}>
            {d === 1 ? at('Last 24 hours') : `${d} ${at('days')}`}
          </button>
        ))}
      </div>
      {failed && <p className="text-sm text-rose-600">{at('Could not load traffic data.')}</p>}
      {!data && !failed && <p className="text-sm text-gray-400 dark:text-slate-500">{at('Loading…')}</p>}
      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
            <Stat icon={<Users size={20} />} label={at('Visitors (per-day unique)')} value={data.totals.visitors} />
            <Stat icon={<Eye size={20} />} label={at('Page views')} value={data.totals.pageViews} />
            <Stat icon={<MousePointerClick size={20} />} label={at('Clicks')} value={data.totals.clicks} />
            <Stat icon={<UserCheck size={20} />} label={at('Signed-in users')} value={data.totals.signedInUsers} />
          </div>
          <DailyChart data={data.daily} />
          <Table title={at('Courses: views, clicks, enrollments')} head={[at('Course'), at('Views'), at('Clicks'), at('Enrollments')]}
            empty={at('No course activity yet.')}
            rows={data.topCourses.map((c) => [c.title ?? c.courseId, c.views, c.clicks, c.enrollments])} />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Table title={at('Most viewed pages')} head={[at('Page'), at('Views'), at('Visitors')]} empty={at('No traffic recorded yet.')}
              rows={data.topPages.map((p) => [p.path, p.views, p.visitors])} />
            <Table title={at('Where visitors come from')} head={[at('Source'), at('Visitors')]} empty={at('No referrers yet.')}
              rows={data.referrers.map((r) => [r.referrer, r.visitors])} />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Table title={at('User flow: from page to page')} head={[at('From'), at('To'), at('Times')]}
              empty={at('No flows yet (needs visitors who accepted analytics cookies).')}
              rows={data.flows.map((f) => [f.from, f.to, f.count])} />
            <Table title={at('Devices')} head={[at('Device'), at('Visitors')]} empty={at('No traffic recorded yet.')}
              rows={data.devices.map((d) => [d.device, d.visitors])} />
          </div>
          <SessionsPanel days={days} />
          <p className="text-xs text-gray-400 dark:text-slate-500">{at('Visitors are counted once per day without storing IP addresses. Raw events are deleted after 180 days.')}</p>
        </>
      )}
    </div>
  );
}
