// Live card preview of the NFC card editor: the real NfcCardView inside a phone frame, links inert. The labels come
// straight from the public locale files, so the preview shows exactly the wording visitors get.
import { useState } from 'react';
import NfcCardView from '../../nfcCard/NfcCardView';
import type { NfcCardContent, NfcCardLabels } from '../../nfcCard/types';
import kaLabels from '../../../../public/locales/ka/nfcCard.json';
import enLabels from '../../../../public/locales/en/nfcCard.json';
import { at } from '../../../i18n/admin';

const LABELS: Record<string, NfcCardLabels> = { ka: kaLabels, en: enLabels };

interface Props {
  content: NfcCardContent;
  qrSvg?: string | null;
}

export default function PhonePreview({ content, qrSvg }: Props) {
  const [lang, setLang] = useState<'ka' | 'en'>('en');
  return (
    <div className="mx-auto w-full max-w-[360px]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-gray-900">{at('Live preview')}</p>
        <div className="flex gap-1 rounded-full bg-gray-100 p-1" role="group" aria-label={at('Preview language')}>
          {(['en', 'ka'] as const).map((code) => (
            <button
              key={code}
              type="button"
              aria-pressed={lang === code}
              onClick={() => setLang(code)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${lang === code ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-500'}`}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-hidden rounded-[2.25rem] border-[9px] border-slate-900 bg-slate-900 shadow-xl">
        <div className="relative h-[640px] overflow-y-auto overflow-x-hidden rounded-[1.6rem]">
          <NfcCardView
            card={content}
            labels={LABELS[lang]}
            lang={lang}
            onLanguageChange={(code) => setLang(code === 'ka' ? 'ka' : 'en')}
            qrSvg={qrSvg}
            vcardUrl={null}
            variant="preview"
          />
        </div>
      </div>
      <p className="mt-3 text-center text-xs text-gray-500">{at('The buttons are switched off in the preview.')}</p>
    </div>
  );
}
