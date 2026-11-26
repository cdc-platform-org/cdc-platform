/**
 * AI-led course: switch the language the AI teacher EXPLAINS in (any of the site's 9 languages).
 * The practice language (English for the Startup English course) never changes.
 */
import { useTranslation } from 'next-i18next';
import { Languages } from 'lucide-react';
import { AGENT_LOCALES, LOCALE_NATIVE_NAMES, AgentLocale } from '../../services/courseAgentService';

export default function ExplanationLanguageSwitch({
  value,
  onChange,
  targetLanguageName,
  disabled,
}: {
  value: string;
  onChange: (locale: AgentLocale) => void;
  targetLanguageName: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation('courseAgent');
  return (
    <div className="rounded-xl border border-cdc-border bg-cdc-surface p-3">
      <label className="flex flex-wrap items-center gap-3 text-sm font-semibold text-cdc-ink">
        <span className="inline-flex items-center gap-2">
          <Languages className="h-4 w-4 text-cdc-primary" aria-hidden />
          {t('language.label')}
        </span>
        <select
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value as AgentLocale)}
          className="rounded-lg border border-cdc-border bg-white px-3 py-1.5 text-sm text-cdc-ink dark:bg-transparent"
        >
          {AGENT_LOCALES.map((code) => (
            <option key={code} value={code}>
              {LOCALE_NATIVE_NAMES[code]}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-1 text-xs text-cdc-muted">{t('language.hint', { target: targetLanguageName })}</p>
    </div>
  );
}
