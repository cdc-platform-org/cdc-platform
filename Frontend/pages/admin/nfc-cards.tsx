// Admin: NFC business cards (digital cards for the team, opened from an NFC chip at /c/<secretToken>).
// List + editor with live preview. SUPER_ADMIN / MANAGER only; the API enforces the same. Logic: components/admin/nfcCards/.
import { useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import NfcCardList from '../../src/components/admin/nfcCards/NfcCardList';
import NfcCardEditor from '../../src/components/admin/nfcCards/NfcCardEditor';
import type { AdminNfcCard } from '../../src/components/nfcCard/types';
import { listNfcCards } from '../../src/services/nfcCardService';
import { at } from '../../src/i18n/admin';

type Mode = { kind: 'list' } | { kind: 'edit'; card: AdminNfcCard | null };

function NfcCardsDashboard() {
  const [cards, setCards] = useState<AdminNfcCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'list' });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCards(await listNfcCards());
    } catch {
      setError(at('Unable to load the cards.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const upsert = (card: AdminNfcCard) =>
    setCards((prev) => (prev.some((c) => c.id === card.id) ? prev.map((c) => (c.id === card.id ? card : c)) : [...prev, card]));

  return (
    <>
      <Head>
        <title>{`${at('NFC business cards')} | Admin`}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      {error && (
        <div role="alert" className="mb-4 flex max-w-6xl items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{error}</span>
          <button type="button" onClick={load} className="font-medium underline">{at('Retry')}</button>
        </div>
      )}
      {mode.kind === 'edit' ? (
        <NfcCardEditor
          key={mode.card?.id ?? 'new'}
          card={mode.card}
          onSaved={(saved) => { upsert(saved); setMode({ kind: 'list' }); }}
          onClose={() => { setMode({ kind: 'list' }); load(); }}
        />
      ) : loading ? (
        <p className="text-sm text-gray-500">{at('Loading…')}</p>
      ) : (
        <NfcCardList
          cards={cards}
          onCreate={() => setMode({ kind: 'edit', card: null })}
          onEdit={(card) => setMode({ kind: 'edit', card })}
          onCardChanged={upsert}
          onCardDeleted={(id) => setCards((prev) => prev.filter((c) => c.id !== id))}
        />
      )}
    </>
  );
}

export default function AdminNfcCardsPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <NfcCardsDashboard />
      </AdminLayout>
    </AdminGuard>
  );
}
