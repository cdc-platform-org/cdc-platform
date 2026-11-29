// List of NFC business cards with the day-to-day actions: on/off switch, copy the NFC link, download the QR (PNG / SVG),
// rotate the secret token, open the editor, delete. Counters are plain numbers (0 AI cost).
import { useState } from 'react';
import { Check, Copy, Download, Eye, ExternalLink, Pencil, Plus, QrCode, RefreshCw, Trash2, UserPlus } from 'lucide-react';
import type { AdminNfcCard } from '../../nfcCard/types';
import { initials } from '../../nfcCard/cardUtils';
import { deleteNfcCard, downloadNfcCardQr, rotateNfcCardToken, updateNfcCard } from '../../../services/nfcCardService';
import { NFC_URL_MAX_BYTES, apiErrorMessage, copyToClipboard, fileSlug, saveBlob, urlBytes } from './cardForm';
import { at } from '../../../i18n/admin';

interface Props {
  cards: AdminNfcCard[];
  onCreate: () => void;
  onEdit: (card: AdminNfcCard) => void;
  onCardChanged: (card: AdminNfcCard) => void;
  onCardDeleted: (id: string) => void;
}

const actionClass = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50';

export default function NfcCardList({ cards, onCreate, onEdit, onCardChanged, onCardDeleted }: Props) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // One wrapper for every row action: marks the row busy, shows a real message when the call fails.
  const run = async (id: string, fallbackMessage: string, task: () => Promise<void>) => {
    setBusyId(id);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(apiErrorMessage(err, fallbackMessage));
    } finally {
      setBusyId(null);
    }
  };

  const toggle = (card: AdminNfcCard) =>
    run(card.id, at('Could not change the status.'), async () => {
      if (card.isActive && !window.confirm(at('Switch this card off? Its link will stop working immediately.'))) return;
      onCardChanged(await updateNfcCard(card.id, { isActive: !card.isActive }));
    });

  const copy = async (card: AdminNfcCard) => {
    if (await copyToClipboard(card.nfcUrl)) {
      setCopiedId(card.id);
      setTimeout(() => setCopiedId((id) => (id === card.id ? null : id)), 1800);
    } else {
      setError(at('Could not copy. Select the link and copy it by hand.'));
    }
  };

  const downloadQr = (card: AdminNfcCard, format: 'png' | 'svg') =>
    run(card.id, at('Could not download the QR code.'), async () => {
      saveBlob(await downloadNfcCardQr(card.id, format), `${fileSlug(card.fullName)}_QR.${format}`);
    });

  const rotate = (card: AdminNfcCard) =>
    run(card.id, at('Could not renew the link.'), async () => {
      const ok = window.confirm(at('Renew the secret link? The old link and every chip / QR printed with it stop working at once; you will have to write the new link onto the chip again.'));
      if (!ok) return;
      onCardChanged(await rotateNfcCardToken(card.id));
    });

  const remove = (card: AdminNfcCard) =>
    run(card.id, at('Could not delete the card.'), async () => {
      if (!window.confirm(`${at('Delete this card permanently?')} ${card.fullName}`)) return;
      await deleteNfcCard(card.id);
      onCardDeleted(card.id);
    });

  return (
    <div className="max-w-6xl">
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">{at('NFC business cards')}</h1>
          <p className="mt-1 max-w-2xl text-sm text-gray-500">
            {at('Digital business cards for the team. Each card has a secret link for an NFC chip; it is not listed anywhere and search engines never see it.')}
          </p>
        </div>
        <button type="button" onClick={onCreate} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">
          <Plus size={16} /> {at('New card')}
        </button>
      </div>

      {error && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {cards.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-gray-500">{at('No cards yet. Create the first one.')}</div>
      ) : (
        <ul className="space-y-4">
          {cards.map((card) => {
            const busy = busyId === card.id;
            const bytes = urlBytes(card.nfcUrl);
            return (
              <li key={card.id} className="rounded-2xl border border-gray-200/80 bg-white/95 p-5 shadow-md shadow-slate-200/40">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-cyan-400 to-fuchsia-500 text-lg font-bold text-white">
                    {card.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={card.avatarUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      initials(card.fullName)
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-semibold text-gray-900">{card.fullName}</p>
                    <p className="truncate text-sm text-gray-500">{card.jobTitle}</p>
                  </div>
                  <div className="flex items-center gap-5 text-sm text-gray-600">
                    <span className="inline-flex items-center gap-1.5" title={at('Times the card was opened')}><Eye size={16} className="text-cyan-600" /> {card.tapCount}</span>
                    <span className="inline-flex items-center gap-1.5" title={at('Times "Save to Contacts" was used')}><UserPlus size={16} className="text-fuchsia-600" /> {card.contactSaveCount}</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={card.isActive}
                    disabled={busy}
                    onClick={() => toggle(card)}
                    className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${card.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-600'}`}
                  >
                    <span className={`h-2 w-2 rounded-full ${card.isActive ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                    {card.isActive ? at('Active') : at('Switched off')}
                  </button>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 px-3 py-2">
                  <code className="min-w-0 flex-1 truncate text-xs text-gray-700">{card.nfcUrl}</code>
                  <span className={`text-[11px] ${bytes < NFC_URL_MAX_BYTES ? 'text-emerald-700' : 'text-amber-700'}`}>{bytes} {at('bytes')}</span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1">
                  <button type="button" onClick={() => copy(card)} className={actionClass}>
                    {copiedId === card.id ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />} {copiedId === card.id ? at('Copied') : at('Copy NFC link')}
                  </button>
                  <button type="button" disabled={busy} onClick={() => downloadQr(card, 'png')} className={actionClass}><QrCode size={14} /> {at('QR PNG')}</button>
                  <button type="button" disabled={busy} onClick={() => downloadQr(card, 'svg')} className={actionClass}><Download size={14} /> {at('QR SVG')}</button>
                  <a href={card.nfcUrl} target="_blank" rel="noopener noreferrer" className={actionClass}><ExternalLink size={14} /> {at('Open card')}</a>
                  <button type="button" disabled={busy} onClick={() => rotate(card)} className={actionClass}><RefreshCw size={14} /> {at('Renew secret link')}</button>
                  <button type="button" onClick={() => onEdit(card)} className={`${actionClass} text-indigo-700 hover:bg-indigo-50`}><Pencil size={14} /> {at('Edit')}</button>
                  <button type="button" disabled={busy} onClick={() => remove(card)} className={`${actionClass} text-red-600 hover:bg-red-50`}><Trash2 size={14} /> {at('Delete')}</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
