/**
 * Small shared controls of the Audio Studio panels (slider row, segmented choice, toggle, panel card) in the cdc-* design
 * tokens, so every panel looks the same. Not here: any audio logic (see engine/ and hooks/useAudioStudio.ts).
 */
import type { ReactNode } from 'react';

export function Panel({ title, hint, children }: { title?: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-card border border-cdc-border bg-cdc-surface shadow-card p-4 md:p-5">
      {title && <h3 className="text-sm font-extrabold text-cdc-ink mb-1">{title}</h3>}
      {hint && <p className="text-xs text-cdc-muted leading-relaxed mb-3">{hint}</p>}
      {children}
    </section>
  );
}

interface SliderRowProps {
  label: ReactNode;
  valueText: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  /** Spoken value for screen readers when the visible text is symbolic ("+2" -> "plus 2 semitones"). */
  ariaValueText?: string;
  testId?: string;
}

export function SliderRow({ label, valueText, value, min, max, step, onChange, disabled, ariaValueText, testId }: SliderRowProps) {
  return (
    <label className="block mb-4 last:mb-0">
      <span className="flex items-center justify-between gap-3 text-sm font-bold text-cdc-ink mb-1.5">
        <span>{label}</span>
        <span className="tabular-nums text-cdc-primary-ink font-extrabold" data-testid={testId ? `${testId}-value` : undefined}>{valueText}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        data-testid={testId}
        aria-valuetext={ariaValueText ?? valueText}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full h-8 accent-cdc-primary cursor-pointer disabled:opacity-50"
      />
    </label>
  );
}

export interface ChoiceOption<K extends string> { key: K; label: ReactNode; hint?: ReactNode }

export function Choice<K extends string>({ options, value, onChange, ariaLabel, testId }: {
  options: ChoiceOption<K>[];
  value: K;
  onChange: (key: K) => void;
  ariaLabel: string;
  testId?: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="flex flex-wrap gap-2" data-testid={testId}>
      {options.map((option) => {
        const selected = option.key === value;
        return (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={selected}
            data-testid={testId ? `${testId}-${option.key}` : undefined}
            onClick={() => onChange(option.key)}
            className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-sm font-bold cursor-pointer transition-colors ${
              selected ? 'bg-cdc-primary text-white border-cdc-primary shadow-sm' : 'bg-cdc-surface text-cdc-ink border-cdc-border hover:border-cdc-primary/40 hover:bg-cdc-primary-soft'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint, testId, disabled }: { checked: boolean; onChange: (checked: boolean) => void; label: ReactNode; hint?: ReactNode; testId?: string; disabled?: boolean }) {
  return (
    <label className={`flex items-start gap-3 min-h-[44px] py-1.5 ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}>
      <input type="checkbox" checked={checked} disabled={disabled} data-testid={testId} onChange={(event) => onChange(event.target.checked)} className="mt-1 w-5 h-5 accent-cdc-primary shrink-0" />
      <span>
        <span className="block text-sm font-bold text-cdc-ink">{label}</span>
        {hint && <span className="block text-xs text-cdc-muted leading-relaxed mt-0.5">{hint}</span>}
      </span>
    </label>
  );
}
