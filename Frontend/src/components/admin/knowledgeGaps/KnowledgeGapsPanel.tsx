// Admin panel block "ჩასამატებელი რესურსები" (resources to add), shown in the sources tab of /admin/aia/knowledge:
// the topics Aia was asked to build a personal course on while the platform knowledge base held no
// material (Backend services/aiaKnowledge). Admins upload the missing documents with the form right
// below, then mark the topic "added"; the list also says when the base already covers a topic, so
// an upload can be seen working. Plain Georgian strings like the rest of that page; the data comes from
// services/adminKnowledgeService.ts. The page itself only mounts this component.
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, EyeOff, FileSearch, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { adminLocale } from '../../../i18n/admin';
import { getKnowledgeGaps, runKnowledgeCurator, updateKnowledgeGap, CuratorRunResult, KnowledgeGap, KnowledgeGapList, KnowledgeGapStatus } from '../../../services/adminKnowledgeService';

const TABS: Array<{ status: KnowledgeGapStatus; label: string; empty: string }> = [
  { status: 'OPEN', label: 'ღია', empty: 'ჯერ არცერთი თემა არ აკლია: აიამ ყველა მოთხოვნაზე ბაზაში მასალა იპოვა.' },
  { status: 'ADDED', label: 'დამატებული', empty: 'ჯერ არცერთი თემა არ არის მონიშნული დამატებულად.' },
  { status: 'DISMISSED', label: 'უგულებელყოფილი', empty: 'უგულებელყოფილი თემა არ არის.' },
];

const BUTTON = 'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50';

interface Props {
  /** Called after a curator run: the library below shows the new drafts. */
  onCurated?: () => void;
}

// Why the curator could not (or did not) draft something, in words an admin can act on.
const curatorError = (err: unknown): string => {
  const data = (err as { response?: { status?: number; data?: { message?: string; code?: string } } })?.response;
  if (data?.data?.code === 'AI_NOT_CONFIGURED') return 'კურატორს Azure OpenAI სჭირდება და ის ამ გარემოში არ არის კონფიგურირებული.';
  if (data?.data?.code === 'DAILY_CAP') return 'კურატორის დღიური ლიმიტი ამოიწურა. სცადეთ ხვალ.';
  if (data?.status === 429) return 'ძალიან ბევრი გაშვება. დაელოდეთ რამდენიმე წუთს.';
  return `კურატორი ვერ გაეშვა${data?.data?.message ? ` (${data.data.message})` : ''}.`;
};

export default function KnowledgeGapsPanel({ onCurated }: Props = {}) {
  const [tab, setTab] = useState<KnowledgeGapStatus>('OPEN');
  const [data, setData] = useState<KnowledgeGapList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // The curator's answer for one topic (what it drafted, what it skipped and why).
  const [curated, setCurated] = useState<{ gapId: string; result: CuratorRunResult } | null>(null);

  const curate = async (gap: KnowledgeGap) => {
    setBusyId(gap.id);
    setError(null);
    setCurated(null);
    try {
      const result = await runKnowledgeCurator({ gapId: gap.id });
      setCurated({ gapId: gap.id, result });
      onCurated?.();
    } catch (err) {
      setError(curatorError(err));
    } finally {
      setBusyId(null);
    }
  };

  const load = useCallback(async (status: KnowledgeGapStatus, isCurrent: () => boolean = () => true) => {
    setLoading(true);
    setError(null);
    try {
      const list = await getKnowledgeGaps(status);
      if (isCurrent()) setData(list);
    } catch {
      if (isCurrent()) setError('ჩასამატებელი რესურსების ჩატვირთვა ვერ მოხერხდა.');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let current = true;
    void load(tab, () => current);
    return () => {
      current = false;
    };
  }, [tab, load]);

  const move = async (gap: KnowledgeGap, status: KnowledgeGapStatus) => {
    setBusyId(gap.id);
    setError(null);
    try {
      await updateKnowledgeGap(gap.id, status);
      await load(tab);
    } catch {
      setError('ცვლილება ვერ შეინახა.');
    } finally {
      setBusyId(null);
    }
  };

  const active = TABS.find((t) => t.status === tab) ?? TABS[0];
  const items = data?.items ?? [];

  return (
    <section data-testid="knowledge-gaps" className="mb-6 rounded-xl border border-gray-200 bg-white p-6">
      <div className="mb-1 flex items-center gap-2">
        <FileSearch className="h-4 w-4 text-indigo-500" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-gray-900">ჩასამატებელი რესურსები{data ? ` (${data.openCount})` : ''}</h2>
      </div>
      <p className="text-xs leading-relaxed text-gray-500">
        როცა აია ცოდნის ბაზაში თემაზე მასალას ვერ პოულობს, თემა აქ ჩნდება. ატვირთეთ შესაბამისი დოკუმენტები ქვემოთ და მონიშნეთ „დამატებულია“.
        მასალაში თემის სახელი და მისი ინსტრუმენტები ისე ჩაწერეთ, როგორც მომხმარებელი ეძებს (ძიება სიტყვებითაც მუშაობს და, ვექტორული ინდექსის ჩართვისას, მნიშვნელობითაც — სხვა ენაზე დასმული კითხვაც პოულობს ქართულ ან ინგლისურ მასალას).
        ღილაკი „მოძებნე აგენტით“ კურატორ აგენტს უშვებს: ის მხოლოდ ოფიციალურ, საჯარო წყაროებს კითხულობს, ყველა ბმულს რეალურად ამოწმებს; ნაპოვნი მასალა <strong>PENDING</strong>-ში ელოდება თქვენს შემოწმებას; ოფიციალური ვებ-დეველოპმენტის დოკუმენტაცია (MDN, react.dev, nextjs.org და სხვ.) პირდაპირ <strong>VERIFIED</strong> ხდება.
      </p>
      <p data-testid="knowledge-gaps-public-note" className="mt-2 text-xs font-medium text-amber-700">
        ყურადღება: PUBLIC მასალა საჯაროა — მას მთავარი გვერდის AI ასისტენტიც იყენებს. ფასიანი ან კონფიდენციალური მასალა PUBLIC სტატუსით არ ატვირთოთ.
      </p>
      {data && (
        <p
          data-testid="knowledge-gaps-mode"
          className={`mt-3 rounded-lg border px-3 py-2 text-xs ${data.blocking ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-gray-200 bg-gray-50 text-gray-600'}`}
        >
          {data.blocking
            ? 'ახლა აია ასეთ თემებზე კურსს არ აგენერირებს და მომხმარებელს წერს, რომ ბაზა ივსება (AIA_REQUIRE_KNOWLEDGE ჩართულია).'
            : 'ახლა აია კურსს მაინც აგენერირებს, თემა კი მხოლოდ ჩაიწერება აქ (AIA_REQUIRE_KNOWLEDGE გამორთულია).'}
        </p>
      )}

      <div role="tablist" aria-label="ჩასამატებელი რესურსების სტატუსი" className="mb-3 mt-4 flex gap-1 border-b border-gray-200">
        {TABS.map((t) => (
          <button
            key={t.status}
            type="button"
            role="tab"
            aria-selected={tab === t.status}
            onClick={() => setTab(t.status)}
            className={`-mb-px border-b-2 px-3 py-2 text-xs font-medium ${tab === t.status ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500 hover:text-gray-800'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {loading && !data ? (
        <p className="text-sm text-gray-400">იტვირთება…</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-gray-400">{active.empty}</p>
      ) : (
        <ul className="max-h-[28rem] space-y-2 overflow-y-auto pr-1" aria-busy={loading}>
          {items.map((gap) => (
            <li key={gap.id} data-testid="knowledge-gap" data-status={gap.status} className="rounded-xl border border-gray-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium text-gray-900">{gap.topic}</p>
                  <p className="mt-0.5 text-xs text-gray-400">
                    მოთხოვნა: {gap.requestCount}
                    {gap.blockedCount > 0 ? ` · უარი: ${gap.blockedCount}` : ''} · ბოლოს: {new Date(gap.lastSeenAt).toLocaleDateString(adminLocale())} · ენა: {gap.language.toUpperCase()}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {busyId === gap.id && <Loader2 className="h-4 w-4 animate-spin text-gray-400" aria-hidden="true" />}
                  {gap.status === 'OPEN' ? (
                    <>
                      <button type="button" disabled={busyId !== null} onClick={() => void curate(gap)} data-testid="gap-curate" className={`${BUTTON} border-violet-300 bg-violet-600 text-white hover:bg-violet-700`}>
                        {busyId === gap.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                        მოძებნე აგენტით
                      </button>
                      <button type="button" disabled={busyId === gap.id} onClick={() => void move(gap, 'ADDED')} data-testid="gap-added" className={`${BUTTON} border-green-200 text-green-700 hover:bg-green-50`}>
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        დამატებულია
                      </button>
                      <button type="button" disabled={busyId === gap.id} onClick={() => void move(gap, 'DISMISSED')} data-testid="gap-dismiss" className={`${BUTTON} border-gray-200 text-gray-600 hover:bg-gray-50`}>
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        უგულებელყოფა
                      </button>
                    </>
                  ) : (
                    <button type="button" disabled={busyId === gap.id} onClick={() => void move(gap, 'OPEN')} data-testid="gap-reopen" className={`${BUTTON} border-gray-200 text-gray-600 hover:bg-gray-50`}>
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      თავიდან გახსნა
                    </button>
                  )}
                </div>
              </div>

              {curated?.gapId === gap.id && (
                <div data-testid="gap-curator-result" className="mt-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-900">
                  <p className="font-medium">
                    {curated.result.created.length > 0
                      ? `კურატორმა ${curated.result.created.length} დრაფტი შექმნა და „დრაფტი“ ხედში დაგელოდებათ დასადასტურებლად.`
                      : 'კურატორმა ახალი დრაფტი ვერ შექმნა.'}{' '}
                    <span className="font-normal text-violet-700">წაკითხულია {curated.result.pagesFetched} გვერდი (ლიმიტი {curated.result.maxPages}).</span>
                  </p>
                  {curated.result.created.length > 0 && (
                    <ul className="mt-1 list-disc pl-4">
                      {curated.result.created.map((item) => (
                        <li key={item.sourceFilename}>{item.title}</li>
                      ))}
                    </ul>
                  )}
                  {[...curated.result.skipped, ...curated.result.failed].length > 0 && (
                    <ul className="mt-1 list-disc pl-4 text-violet-700">
                      {[...curated.result.skipped, ...curated.result.failed].slice(0, 8).map((item, i) => (
                        <li key={`${item.source}-${i}`} className="break-words">{`${item.source}: ${item.reason}`}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {gap.coveredNow && (
                <p data-testid="gap-covered" className="mt-2 rounded-lg bg-green-50 px-3 py-2 text-xs text-green-800">
                  ბაზაში ახლა უკვე არის ამ თემის {gap.passagesNow} მონაკვეთი: შეგიძლიათ მონიშნოთ „დამატებულია“.
                </p>
              )}
              {gap.moduleHints.length > 0 && (
                <div className="mt-2">
                  <p className="mb-1 text-[11px] text-gray-400">რას გეგმავდა აია:</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {gap.moduleHints.map((hint) => (
                      <li key={hint} className="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] text-indigo-700">
                        {hint}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {gap.note && <p className="mt-2 text-xs text-gray-500">{gap.note}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
