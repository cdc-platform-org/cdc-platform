// Studio Pipeline: the Etsy shop connection (OAuth 2.0 PKCE, Backend
// services/etsy/) — Connect / Disconnect, connected shop name, the
// auto-publish-on-approval switch and the callback URL to register in the
// Etsy app. Listings are only ever created as DRAFTS.
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { Link2, LoaderCircle, Store, Unlink } from 'lucide-react';
import { at, atf } from '../../../i18n/admin';
import { disconnectEtsy, EtsyStatus, getEtsyStatus, setEtsyAlwaysPortal, setEtsyAutoPublish, startEtsyConnect } from '../../../services/adminStudioPipelineService';

export default function EtsyConnectCard() {
  const router = useRouter();
  const [status, setStatus] = useState<EtsyStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await getEtsyStatus());
    } catch {
      setMessage({ ok: false, text: at('Could not load the Etsy connection.') });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Result of Etsy's redirect back (?etsy=connected|error).
  useEffect(() => {
    const q = router.query;
    if (q.etsy === 'connected') setMessage({ ok: true, text: atf('Etsy shop connected: {0}', String(q.shop || '')) });
    else if (q.etsy === 'error') setMessage({ ok: false, text: atf('Etsy connection failed: {0}', String(q.message || '')) });
  }, [router.query]);

  const connect = async () => {
    setBusy(true);
    try {
      window.location.href = await startEtsyConnect();
    } catch (err) {
      setBusy(false);
      setMessage({ ok: false, text: (err as { response?: { data?: { message?: string } } })?.response?.data?.message || at('Could not start the Etsy connection.') });
    }
  };

  const disconnect = async () => {
    if (!window.confirm(at('Disconnect the Etsy shop? Existing Etsy drafts stay on Etsy.'))) return;
    setBusy(true);
    try {
      await disconnectEtsy();
      await load();
    } finally {
      setBusy(false);
    }
  };

  const toggleAuto = async (value: boolean) => {
    setBusy(true);
    try {
      setStatus(await setEtsyAutoPublish(value));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            <Store className="w-5 h-5 text-orange-600" /> Etsy
          </h2>
          {status?.connected ? (
            <p className="text-sm text-gray-700">{atf('Connected shop: {0}', status.shopName || status.shopId || '')}</p>
          ) : (
            <p className="text-sm text-gray-500">{at('Not connected. Listings are created on Etsy as drafts only — you activate them yourself.')}</p>
          )}
        </div>
        {status &&
          (status.connected ? (
            <button type="button" onClick={disconnect} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
              <Unlink className="w-4 h-4" /> {at('Disconnect')}
            </button>
          ) : (
            <button type="button" onClick={connect} disabled={busy || !status.apiKeyConfigured} className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50">
              {busy ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} {at('Connect Etsy Shop')}
            </button>
          ))}
      </div>
      {status?.connected && (
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={!!status.autoPublishOnApprove} disabled={busy} onChange={(e) => toggleAuto(e.target.checked)} />
          {at('Create the Etsy draft automatically when a studio product is approved')}
        </label>
      )}
      {status?.connected && (
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            checked={!!status.alwaysUsePortal}
            disabled={busy}
            onChange={async (e) => {
              setBusy(true);
              try {
                setStatus(await setEtsyAlwaysPortal(e.target.checked));
              } finally {
                setBusy(false);
              }
            }}
          />
          {at('Always deliver files through the download portal (access PDF on Etsy)')}
        </label>
      )}
      {status && !status.apiKeyConfigured && <p className="text-xs text-red-600">{at('ETSY_API_KEY is not set on the server.')}</p>}
      {status && (
        <p className="text-[11px] text-gray-400 break-all">
          {at('Callback URL to register in the Etsy app:')} <code>{status.redirectUri}</code>
        </p>
      )}
      {message && <p className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-red-600'}`}>{message.text}</p>}
    </section>
  );
}
