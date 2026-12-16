import { useState } from 'react';
import { Link2, Loader2 } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import BookShareLinks from './BookShareLinks';
import { BookLanguage, bookShareUrl, setBookSharing } from '../../../services/childrensBookService';

// The parent's switch for the public "read & listen" link of a finished
// book. The same link is the QR code on the PDF's back cover, so switching
// it rebuilds the PDF (a few seconds) and turning it back on makes a new
// link: anything printed or forwarded before stays closed.

export default function BookSharePanel({ bookId, title, language, token, disabled, onChanged }: {
  bookId: string;
  title: string;
  language: BookLanguage;
  token: string | null;
  disabled: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation('childrensBook');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enabled = !!token && !disabled;
  const url = token ? bookShareUrl(token, language) : '';

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      await setBookSharing(bookId, !enabled);
      onChanged();
    } catch {
      setError(t('shareFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-purple-100 bg-purple-50/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-medium text-gray-800"><Link2 className="h-4 w-4 text-purple-600" /> {t('shareTitle')}</div>
        <button
          role="switch"
          aria-checked={enabled}
          disabled={busy}
          onClick={toggle}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${enabled ? 'bg-purple-600' : 'bg-gray-300'} disabled:opacity-50`}
          aria-label={t('shareTitle')}
        >
          <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </button>
      </div>
      <p className="mt-2 text-sm text-gray-600">{enabled ? t('shareHintOn') : t('shareHintOff')}</p>
      {busy && <p className="mt-2 flex items-center gap-1.5 text-sm text-purple-700"><Loader2 className="h-4 w-4 animate-spin" />{t('shareUpdating')}</p>}
      {enabled && !busy && <BookShareLinks url={url} title={title} />}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
