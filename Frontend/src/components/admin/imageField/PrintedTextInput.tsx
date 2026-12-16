/**
 * "Text printed on the banner" box shown next to every "make the English banner" button. The image model cannot read
 * Georgian reliably (it invents other words), so the admin states the Georgian wording (one line each: title, subtitle,
 * badge) and the server translates it and dictates the English to the model. A banner without text ticks "no text".
 * Helpers: printedTextToInput (lines → API fields), canGenerate. Not here: the API call (bannerLocalizeService).
 */
import { L } from './imageSpecs';
import type { LocalizeBannerInput } from '../../../services/bannerLocalizeService';

export interface PrintedText { text: string; noText: boolean }

/** Line 1 = title, line 2 = subtitle, line 3 and further = badge. */
export function printedTextToInput(p: PrintedText): Pick<LocalizeBannerInput, 'titleKa' | 'descriptionKa' | 'badgeKa' | 'noText'> {
  if (p.noText) return { noText: true };
  const lines = p.text.split('\n').map((l) => l.trim()).filter(Boolean);
  return { titleKa: lines[0], descriptionKa: lines[1], badgeKa: lines.slice(2).join(' ') || undefined };
}

export function canGenerate(p: PrintedText): boolean {
  return p.noText || p.text.trim().length > 0;
}

export default function PrintedTextInput({ value, onChange, dark = false }: { value: PrintedText; onChange: (v: PrintedText) => void; dark?: boolean }) {
  const box = dark ? 'border-white/20 bg-white/5 text-white placeholder:text-white/40' : 'border-gray-300 bg-white text-gray-900';
  const muted = dark ? 'text-white/60' : 'text-gray-500';
  return (
    <div className="space-y-1">
      <label className={`block text-xs font-medium ${dark ? 'text-white/80' : 'text-gray-700'}`}>
        {L('ბანერზე დაბეჭდილი ქართული ტექსტი (1 ხაზი = სათაური, 2 = ქვესათაური, 3 = ბეჯი)', 'Georgian text printed on the banner (line 1 = title, 2 = subtitle, 3 = badge)')}
      </label>
      <textarea rows={3} disabled={value.noText} value={value.text} onChange={(e) => onChange({ ...value, text: e.target.value })}
        className={`w-full rounded-md border px-2 py-1.5 text-sm disabled:opacity-50 ${box}`} />
      <label className={`flex items-center gap-2 text-xs ${muted}`}>
        <input type="checkbox" checked={value.noText} onChange={(e) => onChange({ ...value, noText: e.target.checked })} />
        {L('ბანერზე ტექსტი არ წერია', 'The banner has no text')}
      </label>
      <p className={`text-xs ${muted}`}>{L('AI ქართულ ასოებს არ კითხულობს, ამიტომ ტექსტი აქ უნდა მიუთითოთ — თარგმნილ ინგლისურს ზუსტად დაბეჭდავს.', 'The AI cannot read Georgian, so give the text here — its English translation is printed exactly.')}</p>
    </div>
  );
}
