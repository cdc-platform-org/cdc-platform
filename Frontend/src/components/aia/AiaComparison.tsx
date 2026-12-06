// Minimalist, emoji-free comparison: ordinary online courses vs ChatGPT vs CDC + Aia (cdc.org.ge homepage).
// Copy: namespace aiaHome (9 locales). The yes / partly / no level of every cell is a code constant below (not translated), shown as an
// SVG mark plus visually hidden text, so the table reads the same without colour. Where a competitor has no disadvantage the cell says
// "partly", not "no": the claims about CDC + Aia are the ones backed by code (see AiaValuePillars.tsx and the PR description).
import { useTranslation } from 'next-i18next';
import { Check, Minus, X } from 'lucide-react';

type Level = 'yes' | 'partly' | 'no';
type RowKey = 'r1' | 'r2' | 'r3' | 'r4' | 'r5' | 'r6' | 'r7';

const ROWS: Array<{ key: RowKey; courses: Level; chatgpt: Level }> = [
  { key: 'r1', courses: 'no', chatgpt: 'partly' },
  { key: 'r2', courses: 'partly', chatgpt: 'no' },
  { key: 'r3', courses: 'partly', chatgpt: 'partly' },
  { key: 'r4', courses: 'no', chatgpt: 'no' },
  { key: 'r5', courses: 'partly', chatgpt: 'partly' },
  { key: 'r6', courses: 'partly', chatgpt: 'no' },
  { key: 'r7', courses: 'no', chatgpt: 'no' },
];

const MARK: Record<Level, { icon: typeof Check; className: string }> = {
  yes: { icon: Check, className: 'text-emerald-600 dark:text-emerald-400' },
  partly: { icon: Minus, className: 'text-amber-600 dark:text-amber-400' },
  no: { icon: X, className: 'text-slate-400 dark:text-slate-500' },
};

function Cell({ level, text, label, strong = false }: { level: Level; text: string; label: string; strong?: boolean }) {
  const { icon: Icon, className } = MARK[level];
  return (
    <td className={`px-4 py-3 align-top ${strong ? 'bg-violet-50/70 dark:bg-violet-950/30' : ''}`}>
      <span className="flex items-start gap-2">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${className}`} strokeWidth={strong ? 3 : 2} aria-hidden />
        <span className={strong ? 'font-bold text-cdc-ink' : 'text-cdc-muted'}>
          <span className="sr-only">{label}: </span>
          {text}
        </span>
      </span>
    </td>
  );
}

export default function AiaComparison() {
  const { t } = useTranslation('aiaHome');
  return (
    <section className="border-t border-cdc-border bg-cdc-bg" aria-labelledby="aia-compare-title" data-testid="aia-compare">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <h2 id="aia-compare-title" className="text-2xl font-black tracking-tight text-cdc-ink sm:text-3xl">{t('compare.title')}</h2>
        <p className="mt-2 max-w-2xl text-cdc-muted">{t('compare.intro')}</p>
        <div className="mt-8 overflow-x-auto rounded-2xl border border-cdc-border bg-cdc-surface">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <caption className="sr-only">{t('compare.title')}</caption>
            <thead>
              <tr className="border-b border-cdc-border text-xs uppercase tracking-wide text-cdc-muted">
                <th scope="col" className="px-4 py-3 font-bold">{t('compare.colFeature')}</th>
                <th scope="col" className="px-4 py-3 font-bold">{t('compare.colCourses')}</th>
                <th scope="col" className="px-4 py-3 font-bold">{t('compare.colChatgpt')}</th>
                <th scope="col" className="bg-violet-50/70 px-4 py-3 font-black text-violet-800 dark:bg-violet-950/30 dark:text-violet-200">{t('compare.colCdc')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cdc-border">
              {ROWS.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className="px-4 py-3 align-top font-bold text-cdc-ink">{t(`compare.${row.key}.label`)}</th>
                  <Cell level={row.courses} text={t(`compare.${row.key}.courses`)} label={t(`compare.${row.courses}`)} />
                  <Cell level={row.chatgpt} text={t(`compare.${row.key}.chatgpt`)} label={t(`compare.${row.chatgpt}`)} />
                  <Cell level="yes" text={t(`compare.${row.key}.cdc`)} label={t('compare.yes')} strong />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
