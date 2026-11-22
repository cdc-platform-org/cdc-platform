// Devices that unlocked one Etsy page, with revoke / block-order actions
// (used by pages/admin/etsy-access.tsx).
import { useCallback, useEffect, useState } from 'react';
import { Ban, Undo2, MonitorX } from 'lucide-react';
import { adminLocale, at } from '../../../i18n/admin';
import { EtsyAccessClaim, adminListEtsyClaims, adminRevokeEtsyClaim, adminBlockEtsyOrder } from '../../../services/etsyAccessService';

export default function EtsyClaimsList({ pageId }: { pageId: string }) {
  const [claims, setClaims] = useState<EtsyAccessClaim[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => setClaims(await adminListEtsyClaims(pageId).catch(() => [])), [pageId]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
      await load();
    } finally {
      setBusy(null);
    }
  };

  if (!claims) return <p className="py-2 text-xs text-gray-400">{at('Loading…')}</p>;
  if (claims.length === 0) return <p className="py-2 text-xs text-gray-500">{at('Nobody has unlocked this page yet.')}</p>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-gray-500">
          <tr>
            <th className="py-1.5 pr-3 font-medium">{at('Order')}</th>
            <th className="py-1.5 pr-3 font-medium">{at('Email')}</th>
            <th className="py-1.5 pr-3 font-medium">{at('Unlocked')}</th>
            <th className="py-1.5 pr-3 font-medium">{at('Last visit')}</th>
            <th className="py-1.5 font-medium" />
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {claims.map((c) => (
            <tr key={c.id} className={c.revoked || c.orderBlocked ? 'text-gray-400' : 'text-gray-700'}>
              <td className="py-1.5 pr-3 font-mono">
                {c.orderNumber}
                {!c.imported && <span className="ml-1 rounded bg-amber-50 px-1 text-[10px] text-amber-700">{at('not in CSV')}</span>}
                {c.orderBlocked && <span className="ml-1 rounded bg-rose-50 px-1 text-[10px] text-rose-700">{at('blocked')}</span>}
              </td>
              <td className="py-1.5 pr-3">{c.email}</td>
              <td className="py-1.5 pr-3">{new Date(c.createdAt).toLocaleString(adminLocale())}</td>
              <td className="py-1.5 pr-3">{new Date(c.lastSeenAt).toLocaleString(adminLocale())}</td>
              <td className="flex justify-end gap-1 py-1.5">
                {!c.revoked && (
                  <button type="button" disabled={busy !== null} onClick={() => run(c.id, () => adminRevokeEtsyClaim(c.id))} className="flex items-center gap-1 rounded border border-gray-200 px-2 py-1 hover:bg-gray-50" title={at('Remove access for this device')}>
                    <MonitorX className="h-3.5 w-3.5" /> {at('Revoke device')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => run(`o-${c.id}`, () => adminBlockEtsyOrder(c.orderNumber, !c.orderBlocked))}
                  className="flex items-center gap-1 rounded border border-gray-200 px-2 py-1 hover:bg-gray-50"
                >
                  {c.orderBlocked ? <Undo2 className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                  {c.orderBlocked ? at('Unblock order') : at('Block order')}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
