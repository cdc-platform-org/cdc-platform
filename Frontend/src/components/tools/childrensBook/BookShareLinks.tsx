/**
 * Share bar for a book's public link: the link itself with a one-tap copy button, a native "share" button where the
 * browser has one, and icons for the common networks (Facebook, WhatsApp, Viber, Telegram, X, e-mail).
 * Used on the owner's dashboard (BookSharePanel) and on the public /book/[token] page. The link switch and the PDF
 * rebuild stay in BookSharePanel.
 */
import { useState } from 'react';
import { Check, Copy, Mail, Share2 } from 'lucide-react';
import { useTranslation } from 'next-i18next';

type Network = { id: string; label: string; color: string; href: (url: string, text: string) => string; path: string };

// Brand glyphs (simple-icons, 24x24, CC0) — lucide has no brand icons.
const NETWORKS: Network[] = [
  { id: 'facebook', label: 'Facebook', color: '#1877F2', href: (u) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}`,
    path: 'M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z' },
  { id: 'whatsapp', label: 'WhatsApp', color: '#25D366', href: (u, t) => `https://wa.me/?text=${encodeURIComponent(`${t} ${u}`)}`,
    path: 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z' },
  { id: 'viber', label: 'Viber', color: '#7360F2', href: (u, t) => `viber://forward?text=${encodeURIComponent(`${t} ${u}`)}`,
    path: 'M11.4 0C9.473.028 5.333.344 3.02 2.467 1.302 4.187.696 6.7.633 9.817.57 12.933.488 18.776 6.12 20.36h.003l-.004 2.416s-.037.977.61 1.177c.777.242 1.234-.5 1.98-1.302.407-.44.972-1.084 1.397-1.58 3.85.326 6.812-.416 7.15-.525.776-.252 5.176-.816 5.892-6.657.74-6.02-.36-9.83-2.34-11.546-.596-.55-3-2.3-8.37-2.32 0 0-.396-.025-1.038-.016zm.067 1.697c.545-.003.88.02.88.02 4.54.01 6.711 1.38 7.233 1.85 1.676 1.43 2.535 4.87 1.905 9.91v.002c-.585 4.87-4.15 5.18-4.808 5.39-.28.09-2.882.737-6.153.524 0 0-2.436 2.94-3.197 3.704-.12.12-.26.167-.352.144-.13-.033-.166-.188-.165-.414l.02-4.018c-4.762-1.32-4.485-6.292-4.43-8.895.054-2.604.543-4.738 1.996-6.173 1.96-1.773 5.474-2.018 7.07-2.044zm.376 2.17a.304.304 0 00-.003.608c1.57.014 2.867.5 3.97 1.485 1.09.97 1.603 2.283 1.683 3.99a.306.306 0 00.61-.02c-.087-1.88-.683-3.392-1.903-4.48-1.21-1.077-2.66-1.57-4.357-1.583zm-3.24.77a.8.8 0 00-.52.195c-.443.34-.84.757-1.13 1.255-.35.6-.17 1.25.02 1.774.4 1.105 1.04 2.257 2 3.485.905 1.16 1.903 2.088 3.027 2.76.59.35 1.18.62 1.7.77.66.19 1.23.07 1.66-.4.34-.37.62-.74.9-1.18.09-.16.1-.35 0-.5-.35-.5-1.3-1.17-1.78-1.5-.28-.19-.62-.1-.78.1l-.61.75c-.15.2-.43.2-.66.12-1.23-.45-2.52-1.66-2.99-2.9-.07-.22-.08-.46.07-.64l.5-.57c.18-.22.25-.55.07-.82-.37-.55-.9-1.25-1.28-1.69-.1-.12-.3-.28-.5-.28zm4.18.4a.304.304 0 00-.022.608c2.37.14 3.32 1.2 3.4 3.35a.304.304 0 10.608-.03c-.09-2.42-1.34-3.82-3.96-3.93zm.14 1.25a.302.302 0 00-.027.605c1.04.07 1.54.55 1.63 1.65a.303.303 0 00.605-.05c-.12-1.43-.9-2.14-2.2-2.2z' },
  { id: 'telegram', label: 'Telegram', color: '#26A5E4', href: (u, t) => `https://t.me/share/url?url=${encodeURIComponent(u)}&text=${encodeURIComponent(t)}`,
    path: 'M11.944 0A12 12 0 000 12a12 12 0 0012 12 12 12 0 0012-12A12 12 0 0012 0a12 12 0 00-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 01.171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z' },
  { id: 'x', label: 'X', color: '#000000', href: (u, t) => `https://twitter.com/intent/tweet?url=${encodeURIComponent(u)}&text=${encodeURIComponent(t)}`,
    path: 'M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932 6.064-6.933zm-1.291 19.49h2.039L6.486 3.24H4.298l13.311 17.403z' },
];

export default function BookShareLinks({ url, title, compact = false }: { url: string; title: string; compact?: boolean }) {
  const { t } = useTranslation('childrensBook');
  const [copied, setCopied] = useState(false);
  const text = t('shareMessage', { title });
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the link is visible and selectable */
    }
  }

  async function nativeShare() {
    try {
      await navigator.share({ title, text, url });
    } catch {
      /* the person closed the share sheet */
    }
  }

  const iconBtn = 'inline-flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white transition hover:scale-105 hover:shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500';

  return (
    <div className={compact ? 'space-y-2' : 'mt-3 space-y-3'}>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input readOnly value={url} onFocus={(event) => event.currentTarget.select()} className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700" aria-label={t('shareTitle')} />
        <button type="button" onClick={copy} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-purple-700 px-4 py-2 text-sm font-medium text-white">
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? t('shareCopied') : t('shareCopy')}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {NETWORKS.map((n) => (
          <a key={n.id} href={n.href(url, text)} target="_blank" rel="noopener noreferrer" className={iconBtn} aria-label={t('shareVia', { network: n.label })} title={t('shareVia', { network: n.label })}>
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill={n.color} aria-hidden="true"><path d={n.path} /></svg>
          </a>
        ))}
        <a href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${text}\n${url}`)}`} className={iconBtn} aria-label={t('shareEmail')} title={t('shareEmail')}>
          <Mail className="h-5 w-5 text-gray-700" aria-hidden="true" />
        </a>
        {canNativeShare && (
          <button type="button" onClick={nativeShare} className={iconBtn} aria-label={t('shareMore')} title={t('shareMore')}>
            <Share2 className="h-5 w-5 text-purple-700" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
