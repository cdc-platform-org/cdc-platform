/**
 * Focus Guard - the rules the learner must read and confirm before an AI-agent course lesson or its exam starts.
 * The confirmation is saved on the server (RULES_ACCEPTED), so it is asked once per course and context.
 * The same rules are in the Terms & Conditions (section 7).
 */
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Loader2, ShieldCheck } from 'lucide-react';

export default function ProctoringRulesGate({ maxWarnings, accepting, failed, onAccept }: { maxWarnings: number; accepting: boolean; failed: boolean; onAccept: () => void }) {
  const { t } = useTranslation('courseProctoring');
  const [agreed, setAgreed] = useState(false);
  const rules = [t('rules.noSwitch'), t('rules.noScreenshot'), t('rules.logged')];

  return (
    <section aria-labelledby="focus-guard-rules-title" className="max-w-2xl mx-auto rounded-2xl border border-cdc-border bg-cdc-surface p-6 md:p-8 text-cdc-ink">
      <h2 id="focus-guard-rules-title" className="flex items-center gap-2 text-xl font-extrabold">
        <ShieldCheck className="w-6 h-6 text-cdc-primary" aria-hidden />
        {t('rules.title')}
      </h2>
      <p className="mt-3 text-sm text-cdc-muted">{t('rules.intro')}</p>
      <ul className="mt-4 space-y-2 list-disc pl-5 text-sm">
        {rules.map((rule) => <li key={rule}>{rule}</li>)}
        <li>{t('rules.consequence', { max: maxWarnings })}</li>
      </ul>
      <p className="mt-3 text-xs text-cdc-muted">{t('rules.noCamera')}</p>

      <label className="mt-5 flex items-start gap-2 text-sm font-semibold cursor-pointer">
        <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        {t('rules.confirm')}
      </label>
      {failed && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{t('rules.error')}</p>}
      <button
        type="button"
        onClick={onAccept}
        disabled={!agreed || accepting}
        className="mt-5 inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-5 py-2.5 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {accepting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
        {t('rules.start')}
      </button>
    </section>
  );
}
