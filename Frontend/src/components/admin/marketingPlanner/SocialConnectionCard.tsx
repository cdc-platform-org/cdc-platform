// Marketing planner: auto-publishing status (Backend services/social/) —
// which platforms publish automatically after approval, what env is
// missing, Meta "Test connection" (page + Instagram username + token
// expiry) and the Google Calendar sharing hint (service-account email only).
import { useEffect, useState } from 'react';
import { CalendarDays, CheckCircle2, CircleAlert, LoaderCircle, PlugZap } from 'lucide-react';
import { getSocialStatus, SocialStatus, MetaConnection, testSocialConnection } from '../../../services/adminMarketingPlannerService';

export default function SocialConnectionCard() {
  const [status, setStatus] = useState<SocialStatus | null>(null);
  const [test, setTest] = useState<MetaConnection | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    getSocialStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  const runTest = async () => {
    setTesting(true);
    try {
      setTest(await testSocialConnection());
    } finally {
      setTesting(false);
    }
  };

  if (!status) return null;
  const Flag = ({ on, label }: { on: boolean; label: string }) => (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${on ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
      {on ? <CheckCircle2 className="w-3.5 h-3.5" /> : <CircleAlert className="w-3.5 h-3.5" />} {label}
    </span>
  );

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-4 space-y-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h2 className="font-semibold text-gray-900">ავტომატური გამოქვეყნება</h2>
          <div className="flex flex-wrap gap-2">
            <Flag on={status.facebook} label="Facebook" />
            <Flag on={status.instagram} label="Instagram" />
            <Flag on={status.calendar} label="Google Calendar" />
          </div>
          <p className="text-xs text-gray-500">დამტკიცებული პოსტი თავის დროზე ავტომატურად გამოქვეყნდება. დაუმტკიცებელი არასოდეს.</p>
          {status.missing.length > 0 && <p className="text-xs text-amber-700">აკლია სერვერის ცვლადები: {status.missing.join(', ')} — მანამდე დამტკიცებული პოსტი ხელით კოპირდება.</p>}
          {status.calendarShareWith && (
            <p className="text-xs text-gray-500 flex items-center gap-1">
              <CalendarDays className="w-3.5 h-3.5" /> კალენდარი გააზიარე ამ ელფოსტასთან უფლებით „Make changes to events“: <code className="break-all">{status.calendarShareWith}</code>
            </p>
          )}
        </div>
        <button type="button" onClick={runTest} disabled={testing} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {testing ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />} კავშირის შემოწმება
        </button>
      </div>
      {test && (
        <div className="rounded-lg bg-gray-50 border border-gray-100 p-3 text-xs space-y-1">
          {test.page && <p>Facebook გვერდი: <b>{test.page.name}</b></p>}
          {test.instagram && <p>Instagram: <b>@{test.instagram.username}</b></p>}
          {test.tokenExpiresAt !== undefined && <p>ტოკენის ვადა: {test.tokenExpiresAt ? new Date(test.tokenExpiresAt).toLocaleString('ka-GE') : 'უვადო'}</p>}
          {test.errors.map((e) => (
            <p key={e} className="text-red-600 break-words">{e}</p>
          ))}
        </div>
      )}
    </section>
  );
}
