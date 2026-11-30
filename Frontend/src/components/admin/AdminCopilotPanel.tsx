/**
 * Admin assistant "Iako" (SUPER_ADMIN only): floating button + chat panel in the admin layout.
 * Reports run immediately; every change is shown as a preview card and only applied after "დადასტურება".
 * Backend: services/adminCopilot (preview -> confirm -> audit log).
 */
import { FormEvent, useEffect, useRef, useState } from 'react';
import { Bot, Loader2, Send, X, Check, Ban } from 'lucide-react';
import {
  CopilotMessage, PendingAction, cancelCopilotAction, confirmCopilotAction, listPendingCopilotActions, sendCopilotChat,
} from '../../services/adminCopilotService';

type Entry = { role: 'user' | 'assistant'; content: string; pending?: PendingAction[] };

const errText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
const WELCOME: Entry = { role: 'assistant', content: 'გამარჯობა, მე იაკო ვარ. შემიძლია გაყიდვების ანგარიშები, კურსების აღწერისა და თარგმანის განახლება, ფასების, AI აგენტებისა და ცოდნის განახლების მართვა. ყველა ცვლილებას ჯერ გაჩვენებ და მხოლოდ დადასტურების შემდეგ შევასრულებ.' };

export default function AdminCopilotPanel() {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([WELCOME]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [acting, setActing] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Pending actions survive a page reload (they live on the server for 15 minutes).
  useEffect(() => {
    if (!open) return;
    listPendingCopilotActions()
      .then((p) => p.length && setEntries((e) => (e.some((x) => x.pending?.length) ? e : [...e, { role: 'assistant', content: 'ადრე მომზადებული ცვლილებები დადასტურებას ელოდება:', pending: p }])))
      .catch(() => undefined);
  }, [open]);

  // A block body on purpose: newer browsers return a Promise from scrollIntoView, and an effect must not return one.
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [entries, busy]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const content = text.trim();
    if (!content || busy) return;
    const history: CopilotMessage[] = [...entries.filter((x) => x !== WELCOME).map((x) => ({ role: x.role, content: x.content })), { role: 'user', content }];
    setEntries((x) => [...x, { role: 'user', content }]);
    setText('');
    setBusy(true);
    try {
      const turn = await sendCopilotChat(history.slice(-20));
      setEntries((x) => [...x, { role: 'assistant', content: turn.reply, pending: turn.pending }]);
    } catch (err) {
      setEntries((x) => [...x, { role: 'assistant', content: errText(err, 'იაკო დროებით მიუწვდომელია. სცადეთ ხელახლა.') }]);
    } finally {
      setBusy(false);
    }
  };

  const resolve = (id: string, note: string) =>
    setEntries((x) => [...x.map((en) => (en.pending ? { ...en, pending: en.pending.filter((p) => p.id !== id) } : en)), { role: 'assistant', content: note }]);

  const confirm = async (a: PendingAction) => {
    setActing(a.id);
    try {
      const r = await confirmCopilotAction(a.id);
      resolve(a.id, `შესრულდა: ${r.summary}. ჩანაწერი დაემატა audit log-ში.`);
    } catch (err) {
      resolve(a.id, `ვერ შესრულდა: ${errText(err, 'შეცდომა')}`);
    } finally {
      setActing(null);
    }
  };
  const cancel = async (a: PendingAction) => {
    setActing(a.id);
    try {
      await cancelCopilotAction(a.id);
      resolve(a.id, `გაუქმდა: ${a.preview.summary}.`);
    } catch (err) {
      resolve(a.id, `გაუქმება ვერ მოხერხდა: ${errText(err, 'შეცდომა')}`);
    } finally {
      setActing(null);
    }
  };

  return (
    <>
      {!open && (
        <button type="button" onClick={() => setOpen(true)} aria-label="იაკოს გახსნა" className="fixed bottom-6 right-6 z-40 flex items-center gap-2 rounded-full bg-indigo-600 px-5 py-3.5 text-sm font-bold text-white shadow-lg border-none cursor-pointer hover:bg-indigo-700">
          <Bot className="h-5 w-5" aria-hidden /> იაკო
        </button>
      )}
      {open && (
        <div role="dialog" aria-label="იაკო" className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-gray-200 bg-white shadow-2xl sm:w-[440px] dark:border-slate-800 dark:bg-slate-900">
          <header className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-slate-800">
            <span className="flex items-center gap-2 font-bold text-gray-900 dark:text-white"><Bot className="h-5 w-5 text-indigo-600" aria-hidden /> იაკო</span>
            <button type="button" onClick={() => setOpen(false)} aria-label="დახურვა" className="bg-transparent border-none cursor-pointer text-gray-500"><X className="h-5 w-5" /></button>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm">
            {entries.map((en, i) => (
              <div key={i} className={en.role === 'user' ? 'text-right' : ''}>
                <p className={`inline-block max-w-full whitespace-pre-wrap rounded-2xl px-3 py-2 text-left ${en.role === 'user' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-900 dark:bg-slate-800 dark:text-slate-100'}`}>{en.content}</p>
                {en.pending?.map((a) => (
                  <div key={a.id} className="mt-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-left text-gray-900 dark:bg-amber-950/30 dark:text-slate-100">
                    <p className="font-bold">{a.preview.summary}</p>
                    <p className="text-xs text-gray-600 dark:text-slate-400">{a.preview.target.type}: {a.preview.target.label}</p>
                    <ul className="mt-2 space-y-1 text-xs">
                      {a.preview.changes.map((c, ci) => (
                        <li key={ci}><b>{c.field}</b>: <span className="text-red-700 line-through dark:text-red-300">{c.from || '—'}</span> → <span className="text-emerald-700 dark:text-emerald-300">{c.to || '—'}</span></li>
                      ))}
                    </ul>
                    {a.preview.warnings?.map((w, wi) => <p key={wi} className="mt-2 text-xs font-semibold text-amber-800 dark:text-amber-300">⚠ {w}</p>)}
                    <div className="mt-3 flex gap-2">
                      <button type="button" disabled={acting === a.id} onClick={() => confirm(a)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white border-none cursor-pointer disabled:opacity-60">
                        {acting === a.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} დადასტურება
                      </button>
                      <button type="button" disabled={acting === a.id} onClick={() => cancel(a)} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-bold text-gray-700 cursor-pointer disabled:opacity-60">
                        <Ban className="h-3.5 w-3.5" /> გაუქმება
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ))}
            {busy && <p className="inline-flex items-center gap-2 text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> იაკო მუშაობს...</p>}
            <div ref={endRef} />
          </div>

          <form onSubmit={send} className="flex gap-2 border-t border-gray-200 p-3 dark:border-slate-800">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} placeholder="მაგ.: რამდენი პროდუქტი გაიყიდა დღეს?" className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
            <button type="submit" disabled={busy || !text.trim()} aria-label="გაგზავნა" className="rounded-lg bg-indigo-600 px-3 text-white border-none cursor-pointer disabled:opacity-50"><Send className="h-4 w-4" /></button>
          </form>
        </div>
      )}
    </>
  );
}
