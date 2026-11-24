/**
 * Class chat for the live classroom (Backend routes/liveClassroom.ts
 * /messages). Polls every 4 seconds for new messages; the trainer can remove
 * a message for everyone. Copy: public/locales/<lang>/classroom.json.
 */
import { FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { MessageSquare, SendHorizontal, Trash2, BadgeCheck } from 'lucide-react';
import {
  ClassroomChatMessage,
  fetchClassroomMessages,
  sendClassroomMessage,
  hideClassroomMessage,
} from '../../services/liveClassroomService';

const MAX_LENGTH = 1000;

export default function ClassroomChat({ trainingId, canManage, currentUserId }: { trainingId: string; canManage: boolean; currentUserId?: string }) {
  const { t, i18n } = useTranslation('classroom');
  const [messages, setMessages] = useState<ClassroomChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastSeen = useRef<string | undefined>(undefined);

  useEffect(() => {
    let active = true;
    lastSeen.current = undefined;
    setMessages([]);
    const load = async (full = false) => {
      try {
        const fresh = await fetchClassroomMessages(trainingId, full ? undefined : lastSeen.current);
        if (!active) return;
        if (full) setMessages(fresh);
        else if (fresh.length) setMessages((current) => [...current, ...fresh.filter((m) => !current.some((c) => c.id === m.id))]);
        if (fresh.length) lastSeen.current = fresh[fresh.length - 1].createdAt;
      } catch { /* keep the last good list; the next poll retries */ }
    };
    void load(true);
    const poll = window.setInterval(() => void load(), 4000);
    // A full reload every minute also drops messages the trainer removed.
    const resync = window.setInterval(() => void load(true), 60_000);
    return () => { active = false; window.clearInterval(poll); window.clearInterval(resync); };
  }, [trainingId]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const message = await sendClassroomMessage(trainingId, body);
      setMessages((current) => current.some((m) => m.id === message.id) ? current : [...current, message]);
      lastSeen.current = message.createdAt;
      setDraft('');
    } catch (err) {
      const code = (err as { response?: { data?: { code?: string } } })?.response?.data?.code;
      setError(code === 'TOO_FAST' ? t('chatTooFast') : code === 'TOO_LONG' ? t('chatTooLong') : t('chatFailed'));
    } finally {
      setSending(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await hideClassroomMessage(trainingId, id);
      setMessages((current) => current.filter((m) => m.id !== id));
    } catch { setError(t('chatFailed')); }
  };

  return (
    <section aria-label={t('chatTitle')} className="flex h-[28rem] min-w-0 flex-col rounded-2xl border border-slate-800 bg-slate-900/90 lg:h-[36rem]">
      <h2 className="flex items-center gap-2 border-b border-slate-800 px-4 py-3 text-xs font-black uppercase tracking-wider text-cyan-300">
        <MessageSquare className="h-4 w-4" aria-hidden />{t('chatTitle')}
      </h2>
      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
        {messages.length === 0 ? (
          <p className="text-xs text-slate-400">{t('chatEmpty')}</p>
        ) : messages.map((m) => (
          <div key={m.id} className={`group rounded-xl px-3 py-2 text-sm ${m.userId === currentUserId ? 'bg-cyan-500/10' : 'bg-slate-950/70'}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-slate-200">
                <span className="truncate">{m.authorName}</span>
                {m.isTrainer && <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-cyan-400/40 px-1.5 text-[10px] text-cyan-300"><BadgeCheck className="h-3 w-3" aria-hidden />{t('trainerBadge')}</span>}
              </p>
              <span className="shrink-0 text-[10px] text-slate-500">{new Date(m.createdAt).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <p className="mt-1 whitespace-pre-line break-words text-slate-100">{m.body}</p>
            {canManage && (
              <button type="button" onClick={() => void remove(m.id)} className="mt-1 inline-flex items-center gap-1 border-none bg-transparent p-0 text-[11px] text-rose-300 opacity-70 hover:opacity-100">
                <Trash2 className="h-3 w-3" aria-hidden />{t('hide')}
              </button>
            )}
          </div>
        ))}
      </div>
      <form onSubmit={submit} className="border-t border-slate-800 p-3">
        {error && <p role="alert" className="mb-2 text-xs text-rose-300">{error}</p>}
        <div className="flex gap-2">
          <label className="sr-only" htmlFor={`chat-${trainingId}`}>{t('chatPlaceholder')}</label>
          <textarea
            id={`chat-${trainingId}`}
            rows={2}
            value={draft}
            maxLength={MAX_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(e as unknown as FormEvent); } }}
            placeholder={t('chatPlaceholder')}
            className="min-w-0 flex-1 resize-none rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500"
          />
          <button type="submit" disabled={sending || !draft.trim()} aria-label={t('send')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border-none bg-cyan-600 px-3 text-white disabled:opacity-50">
            <SendHorizontal className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </form>
    </section>
  );
}
