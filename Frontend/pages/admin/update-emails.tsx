/**
 * Admin page "Update e-mails": the explicit, opt-in way to e-mail subscribers about a big platform change or an
 * important edit of an existing course (small edits never send anything). Also shows how the automatic mails
 * (a course or workshop published for the first time) were delivered. Only users who ticked "send me updates"
 * receive anything; each person gets a given update at most once. Sending runs in the background.
 * Backend: routes/admin/adminUpdateAnnouncements.ts; services in src/services/updateEmailService.ts.
 */
import { useCallback, useEffect, useState, FormEvent } from 'react';
import Head from 'next/head';
import { Send } from 'lucide-react';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import { at, atf, adminLocale } from '../../src/i18n/admin';
import {
  createUpdateAnnouncement,
  getUpdateAnnouncements,
  UpdateAnnouncementRow,
  UpdateEventSummary,
} from '../../src/services/updateEmailService';

const INPUT = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500';
const STATUSES = ['SENT', 'PENDING', 'SENDING', 'FAILED', 'SKIPPED'] as const;

function DeliveryCounts({ counts }: { counts: UpdateEventSummary['counts'] }) {
  const labels: Record<(typeof STATUSES)[number], string> = {
    SENT: at('sent'),
    PENDING: at('waiting'),
    SENDING: at('sending'),
    FAILED: at('failed'),
    SKIPPED: at('skipped'),
  };
  const shown = STATUSES.filter((status) => counts[status]);
  if (shown.length === 0) return <span className="text-gray-400">—</span>;
  return (
    <span className="text-xs text-gray-600">
      {shown.map((status) => `${labels[status]}: ${counts[status]}`).join(' · ')}
    </span>
  );
}

function eventLabel(eventKey: string) {
  const [type] = eventKey.split(':');
  if (type === 'course_published') return at('Course published');
  if (type === 'live_training_published') return at('Workshop published');
  return at('Platform update');
}

export default function AdminUpdateEmailsPage() {
  const [subscribers, setSubscribers] = useState<number | null>(null);
  const [announcements, setAnnouncements] = useState<UpdateAnnouncementRow[]>([]);
  const [events, setEvents] = useState<UpdateEventSummary[]>([]);
  const [title, setTitle] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [body, setBody] = useState('');
  const [bodyEn, setBodyEn] = useState('');
  const [linkPath, setLinkPath] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await getUpdateAnnouncements();
      setSubscribers(data.subscribers);
      setAnnouncements(data.announcements);
      setEvents(data.events.filter((event) => !event.eventKey.startsWith('platform_update:')));
    } catch {
      setError(at('Could not load the update e-mails.'));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    // An announcement goes to every subscriber and cannot be recalled: ask first.
    if (!window.confirm(atf('Send this update by e-mail to {0} subscriber(s)? It cannot be undone.', subscribers ?? 0))) return;
    setSending(true);
    try {
      const { recipients } = await createUpdateAnnouncement({
        title,
        body,
        ...(titleEn.trim() ? { titleEn } : {}),
        ...(bodyEn.trim() ? { bodyEn } : {}),
        ...(linkPath.trim() ? { linkPath } : {}),
      });
      setResult(atf('Queued for {0} subscriber(s). The e-mails are sent in the background.', recipients));
      setTitle(''); setTitleEn(''); setBody(''); setBodyEn(''); setLinkPath('');
      void load();
    } catch (err) {
      const response = (err as { response?: { status?: number; data?: { message?: string; errors?: { message: string }[] } } }).response;
      if (response?.status === 409) setError(at('This exact update was already announced.'));
      else setError(response?.data?.errors?.map((issue) => issue.message).join(' ') || response?.data?.message || at('Sending failed.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <AdminGuard>
      <AdminLayout>
        <Head><title>{at('Update e-mails')} | CDC Admin</title></Head>
        <div className="max-w-4xl">
          <h1 className="text-lg font-semibold text-gray-900 mb-1">{at('Update e-mails')}</h1>
          <p className="text-sm text-gray-500 mb-2">
            {at('E-mails about new courses and workshops go out automatically the first time they are published. Use this form only for a big platform change or an important update of an existing course, so that small edits never reach people.')}
          </p>
          <p className="text-sm text-gray-700 mb-6">
            {at('Subscribers (opted in)')}: <strong>{subscribers ?? '…'}</strong>
          </p>

          <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
            {error && <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">{error}</div>}
            {result && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm text-emerald-700">{result}</div>}

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5" htmlFor="update-title">{at('Title (Georgian)')}</label>
              <input id="update-title" className={INPUT} value={title} onChange={(e) => setTitle(e.target.value)} required minLength={3} maxLength={120} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5" htmlFor="update-body">{at('Short text (Georgian)')}</label>
              <textarea id="update-body" className={INPUT} rows={4} value={body} onChange={(e) => setBody(e.target.value)} required minLength={10} maxLength={1500} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5" htmlFor="update-title-en">{at('Title (English, optional)')}</label>
                <input id="update-title-en" className={INPUT} value={titleEn} onChange={(e) => setTitleEn(e.target.value)} maxLength={120} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5" htmlFor="update-link">{at('Link (optional, e.g. /courses/…)')}</label>
                <input id="update-link" className={INPUT} value={linkPath} onChange={(e) => setLinkPath(e.target.value)} maxLength={300} placeholder="/courses" />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5" htmlFor="update-body-en">{at('Short text (English, optional)')}</label>
              <textarea id="update-body-en" className={INPUT} rows={3} value={bodyEn} onChange={(e) => setBodyEn(e.target.value)} maxLength={1500} />
            </div>
            <p className="text-xs text-gray-500">
              {at('Subscribers who read the site in another language receive the English text when it is filled in, otherwise the Georgian one.')}
            </p>
            <button type="submit" disabled={sending || !title.trim() || !body.trim()} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
              <Send className="w-4 h-4" aria-hidden="true" />
              {sending ? at('Sending…') : at('Send to subscribers')}
            </button>
          </form>

          <h2 className="mt-8 mb-2 text-sm font-semibold text-gray-900">{at('Sent platform updates')}</h2>
          <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
            {announcements.length === 0 && <p className="p-4 text-sm text-gray-500">{at('Nothing sent yet.')}</p>}
            {announcements.map((announcement) => (
              <div key={announcement.id} className="p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-gray-900">{announcement.title}</p>
                  <time className="text-xs text-gray-400" dateTime={announcement.createdAt}>{new Date(announcement.createdAt).toLocaleString(adminLocale())}</time>
                </div>
                <p className="mt-1 text-xs text-gray-500 line-clamp-2">{announcement.body}</p>
                <p className="mt-2"><DeliveryCounts counts={announcement.delivery} /></p>
              </div>
            ))}
          </div>

          <h2 className="mt-8 mb-2 text-sm font-semibold text-gray-900">{at('Automatic e-mails (last 30 days)')}</h2>
          <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
            {events.length === 0 && <p className="p-4 text-sm text-gray-500">{at('No course or workshop was announced yet.')}</p>}
            {events.map((event) => (
              <div key={event.eventKey} className="flex flex-wrap items-center justify-between gap-2 p-4">
                <span className="text-sm text-gray-800">{eventLabel(event.eventKey)} <span className="text-xs text-gray-400">{event.eventKey.split(':')[1]?.slice(0, 8)}</span></span>
                <DeliveryCounts counts={event.counts} />
              </div>
            ))}
          </div>
        </div>
      </AdminLayout>
    </AdminGuard>
  );
}
