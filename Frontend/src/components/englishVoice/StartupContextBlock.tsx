/**
 * "My startup context" block of the English voice practice: idea/product, target customer, goal and an optional light file
 * (.txt, .md, .docx up to 150 KB). Saved in this browser only; the practice sends one short compact text (startupContext.ts).
 */
import { useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import {
  CUSTOMER_MAX, FILE_BYTES_MAX, IDEA_MAX, SENT_MAX, StartupContext, StartupFileError, StartupGoal, compactStartup, readStartupFile,
} from './startupContext';

interface Props { value: StartupContext; onChange: (next: StartupContext) => void }

const GOALS: StartupGoal[] = ['', 'INVESTOR', 'CLIENT', 'PARTNER'];
const FIELD = 'mt-1 w-full rounded-lg border border-cdc-border bg-white p-2 text-sm text-cdc-ink';

export default function StartupContextBlock({ value, onChange }: Props) {
  const { t } = useTranslation('englishVoice');
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const sent = compactStartup(value);

  async function pick(file: File | undefined) {
    if (!file) return;
    setFileError(null);
    try {
      const text = await readStartupFile(file);
      onChange({ ...value, fileName: file.name, fileText: text });
    } catch (err) {
      setFileError(t(`startup.fileErrors.${err instanceof StartupFileError ? err.code : 'UNREADABLE'}`));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <section aria-labelledby="ev-startup" className="space-y-3 rounded-xl border border-cdc-border bg-cdc-bg p-4">
      <div>
        <h3 id="ev-startup" className="text-sm font-extrabold text-cdc-ink">{t('startup.title')}</h3>
        <p className="text-xs text-cdc-muted">{t('startup.hint')}</p>
      </div>
      <label className="block text-xs font-semibold text-cdc-ink">
        {t('startup.idea')}
        <textarea value={value.idea} maxLength={IDEA_MAX} rows={2} onChange={(e) => onChange({ ...value, idea: e.target.value })} placeholder={t('startup.ideaPlaceholder')} className={FIELD} />
      </label>
      <label className="block text-xs font-semibold text-cdc-ink">
        {t('startup.customer')}
        <input value={value.customer} maxLength={CUSTOMER_MAX} onChange={(e) => onChange({ ...value, customer: e.target.value })} placeholder={t('startup.customerPlaceholder')} className={FIELD} />
      </label>
      <label className="block text-xs font-semibold text-cdc-ink">
        {t('startup.goal')}
        <select value={value.goal} onChange={(e) => onChange({ ...value, goal: e.target.value as StartupGoal })} className={FIELD}>
          {GOALS.map((g) => <option key={g || 'none'} value={g}>{t(`startup.goals.${g || 'none'}`)}</option>)}
        </select>
      </label>
      <div className="text-xs font-semibold text-cdc-ink">
        {t('startup.file')}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept=".txt,.md,.docx" onChange={(e) => void pick(e.target.files?.[0])} className="text-xs font-normal" aria-label={t('startup.file')} />
          {value.fileName && (
            <button type="button" onClick={() => onChange({ ...value, fileName: '', fileText: '' })} className="cursor-pointer text-xs font-bold text-cdc-primary-ink underline">
              {t('startup.fileRemove', { name: value.fileName })}
            </button>
          )}
        </div>
        <p className="mt-1 text-[11px] font-normal text-cdc-muted">{t('startup.fileHint', { kb: Math.round(FILE_BYTES_MAX / 1024) })}</p>
        {fileError && <p role="alert" className="mt-1 text-xs font-bold text-red-600">{fileError}</p>}
      </div>
      <p className="text-[11px] text-cdc-muted">{t('startup.privacy', { n: SENT_MAX })}{sent ? ` · ${t('startup.sending', { n: sent.length })}` : ''}</p>
    </section>
  );
}
