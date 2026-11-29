import { useState, useEffect, useCallback } from 'react';
import Head from 'next/head';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import {
  getCoursePayments,
  reverifyCoursePayment,
  reverifyStripePayment,
  grantCourseAccess,
  getAdminBillingSettings,
  updateAdminBillingSettings,
  CoursePaymentRow,
} from '../../src/services/adminFinanceService';
import RefundPaymentDialog from '../../src/components/admin/RefundPaymentDialog';

import { adminLocale, at, atf } from '../../src/i18n/admin';
function formatGel(minorUnits: number, currency: string): string {
  return `${(minorUnits / 100).toFixed(2)} ${currency}`;
}

const STATUS_BADGE: Record<string, string> = {
  PENDING: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/20 shadow-amber-400/30 dark:shadow-amber-500/20',
  COMPLETED: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/20 shadow-emerald-400/30 dark:shadow-emerald-500/20',
  FAILED: 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400 border-red-200 dark:border-red-500/20 shadow-red-400/30 dark:shadow-red-500/20',
  CANCELLED: 'bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-slate-400 border-gray-200 dark:border-slate-700 shadow-transparent',
  PARTIALLY_REFUNDED: 'bg-fuchsia-50 dark:bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-400 border-fuchsia-200 dark:border-fuchsia-500/20 shadow-fuchsia-400/30 dark:shadow-fuchsia-500/20',
  REFUNDED: 'bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-200 dark:border-purple-500/20 shadow-purple-400/30 dark:shadow-purple-500/20',
};

function GrantAccessForm({ onGranted }: { onGranted: () => void }) {
  const [userEmail, setUserEmail] = useState('');
  const [courseId, setCourseId] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      await grantCourseAccess({ userEmail, courseId, note: note || undefined });
      setMessage(at("✓ Access granted."));
      setUserEmail('');
      setCourseId('');
      setNote('');
      onGranted();
    } catch {
      setMessage(at("Unable to grant access — check the email and course ID."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white/90 dark:bg-slate-900/70 backdrop-blur-md border border-gray-200 dark:border-white/10 shadow-md shadow-slate-200/40 dark:shadow-none rounded-xl p-5 mb-8 transition-colors">
      <h3 className="font-semibold text-sm text-gray-900 dark:text-white mb-1">{at("Manual Course Grant")}</h3>
      <p className="text-xs text-gray-500 dark:text-slate-400 mb-4">{at("For students who paid via bank transfer, outside BOG checkout.")}</p>
      {message && <div className="mb-3 text-xs text-gray-600 dark:text-slate-300">{message}</div>}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-2">
        <input
          required
          placeholder={at("Student email")}
          value={userEmail}
          onChange={(e) => setUserEmail(e.target.value)}
          className="rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-2 text-sm"
        />
        <input
          required
          placeholder={at("Course ID")}
          value={courseId}
          onChange={(e) => setCourseId(e.target.value)}
          className="rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-2 text-sm"
        />
        <input
          placeholder={at("Note (optional)")}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-2 text-sm"
        />
        <button type="submit" disabled={submitting} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
          {submitting ? at("Granting…") : at("Grant Access")}
        </button>
      </form>
    </div>
  );
}

// Configures the manual bank-transfer alternative shown in
// PaymentMethodsCard.tsx (Settings > Payment Methods) for users who don't
// want to attach a card. IBAN is required for the section to render there
// at all — bank name / recipient are optional context lines under it.
function BankTransferSettingsForm() {
  const [iban, setIban] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    getAdminBillingSettings()
      .then((s) => {
        setIban(s.bankTransferIban ?? '');
        setBankName(s.bankTransferBankName ?? '');
        setAccountName(s.bankTransferAccountName ?? '');
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await updateAdminBillingSettings({ bankTransferIban: iban, bankTransferBankName: bankName, bankTransferAccountName: accountName });
      setMessage(at("✓ Saved."));
    } catch {
      setMessage(at("Unable to save — check the IBAN format."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white/90 dark:bg-slate-900/70 backdrop-blur-md border border-gray-200 dark:border-white/10 shadow-md shadow-slate-200/40 dark:shadow-none rounded-xl p-5 mb-8 transition-colors">
      <h3 className="font-semibold text-sm text-gray-900 dark:text-white mb-1">{at("Bank Transfer Settings")}</h3>
      <p className="text-xs text-gray-500 dark:text-slate-400 mb-4">
        {at("Shown to users as a manual bank-transfer alternative to attaching a card (Settings → Payment Methods). Leave IBAN blank to hide the option entirely.")}
      </p>
      {loading ? (
        <p className="text-xs text-gray-400 dark:text-slate-500">{at("Loading…")}</p>
      ) : (
        <>
          {message && <div className="mb-3 text-xs text-gray-600 dark:text-slate-300">{message}</div>}
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <input
              placeholder={at("IBAN (e.g. GE29TB...)")}
              value={iban}
              onChange={(e) => setIban(e.target.value)}
              className="rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-2 text-sm font-mono"
            />
            <input
              placeholder={at("Bank name (optional)")}
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-2 text-sm"
            />
            <input
              placeholder={at("Recipient name (optional)")}
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              className="rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-2 text-sm"
            />
            <button type="submit" disabled={saving} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
              {saving ? at("Saving…") : at("Save")}
            </button>
          </form>
        </>
      )}
    </div>
  );
}

const PURPOSE_LABEL: Record<CoursePaymentRow['purpose'], string> = {
  get AI_TOOL_SUBSCRIPTION() { return at("AI tool subscription"); },
  get LEARNING_PASS() { return at("Learning pass"); },
  get COURSE() { return at("Course"); },
  get MENTORSHIP() { return at("Mentorship"); },
  get GIG_ESCROW_FUNDING() { return at("Gig Escrow"); },
  get PRODUCT() { return at("Product"); },
  get HR_SUPPORT() { return at("HR Support"); },
  get LIVE_TRAINING() { return at("Live Training"); },
  get ENGLISH_TUTOR_SUBSCRIPTION() { return at("AI Tutor"); },
  get CHILDRENS_BOOK() { return at("Children's Book"); },
  get GIFT_CARD() { return at("Gift card"); },
};

function exportPaymentsCsv(payments: CoursePaymentRow[]) {
  const header = ['Order ID', 'Gateway', 'User', 'Email', 'Purpose', 'Reference', 'Amount', 'Refunded', 'Currency', 'Status', 'Created At', 'Completed At'];
  const rows = payments.map((p) => [
    p.bogOrderId,
    p.gateway,
    p.user.name,
    p.user.email,
    PURPOSE_LABEL[p.purpose] ?? p.purpose,
    p.courseTitle,
    (p.amount / 100).toFixed(2),
    ((p.refundedAmount ?? 0) / 100).toFixed(2),
    p.currency,
    p.status,
    p.createdAt,
    p.completedAt ?? '',
  ]);
  const escapeCsv = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const csv = [header, ...rows].map((r) => r.map((v) => escapeCsv(String(v))).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bog-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function AdminFinanceDashboard() {
  const [payments, setPayments] = useState<CoursePaymentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [purposeFilter, setPurposeFilter] = useState('');
  const [refundTarget, setRefundTarget] = useState<CoursePaymentRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getCoursePayments({ status: statusFilter || undefined, purpose: purposeFilter || undefined, pageSize: 50 });
      setPayments(result.data);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, purposeFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const handleReverify = async (id: string, gateway: CoursePaymentRow['gateway']) => {
    setBusyId(id);
    try {
      const updated = gateway === 'STRIPE' ? await reverifyStripePayment(id) : await reverifyCoursePayment(id);
      setPayments((prev) => prev.map((p) => (p.id === id ? updated : p)));
    } catch {
      alert(atf("Re-verification failed — could not reach {0}.", gateway === 'STRIPE' ? 'Stripe' : 'BOG'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRefunded = (message: string) => {
    setRefundTarget(null);
    setNotice(message);
    load();
  };

  return (
    <>
      <Head>
        <title>{at("Course Finance | Admin")}</title>
      </Head>
      <div className="max-w-6xl">
        <div className="mb-8 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">{at("Payment Finance")}</h1>
            <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">{at("BOG Pay + Stripe transaction ledger — every purchase type (courses, products, books, live trainings, mentorship, gig escrow…). BOG payments can be refunded from here.")}</p>
          </div>
          <button
            type="button"
            disabled={payments.length === 0}
            onClick={() => exportPaymentsCsv(payments)}
            className="text-xs font-medium px-3 py-2 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            {at("Export CSV")}
          </button>
        </div>

        {notice && (
          <div className="mb-6 flex items-start justify-between gap-4 rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-emerald-700 dark:text-emerald-300" aria-label={at("Dismiss")}>×</button>
          </div>
        )}

        <GrantAccessForm onGranted={load} />
        <BankTransferSettingsForm />

        <div className="flex flex-wrap items-center gap-2 mb-4">
          {['', 'PENDING', 'COMPLETED', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED'].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`text-xs font-medium px-3 py-1.5 rounded-lg border ${statusFilter === s ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white dark:bg-slate-900/60 text-gray-600 dark:text-slate-300 border-gray-200 dark:border-slate-700'}`}
            >
              {s ? s.replace('_', ' ') : at("All statuses")}
            </button>
          ))}
          <span className="w-px h-5 bg-gray-200 dark:bg-slate-700 mx-1" />
          {(['', 'LEARNING_PASS', 'AI_TOOL_SUBSCRIPTION', 'COURSE', 'PRODUCT', 'CHILDRENS_BOOK', 'LIVE_TRAINING', 'ENGLISH_TUTOR_SUBSCRIPTION', 'GIFT_CARD', 'MENTORSHIP', 'HR_SUPPORT', 'GIG_ESCROW_FUNDING'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPurposeFilter(p)}
              className={`text-xs font-medium px-3 py-1.5 rounded-lg border ${purposeFilter === p ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white dark:bg-slate-900/60 text-gray-600 dark:text-slate-300 border-gray-200 dark:border-slate-700'}`}
            >
              {p ? PURPOSE_LABEL[p] : at("All purposes")}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="text-sm text-gray-400 dark:text-slate-500">{at("Loading…")}</p>
        ) : payments.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-slate-400">{at("No transactions found.")}</p>
        ) : (
          <div className="bg-white/90 dark:bg-slate-900/70 backdrop-blur-md border border-gray-200 dark:border-white/10 shadow-md shadow-slate-200/40 dark:shadow-none rounded-xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-500 dark:text-slate-400 uppercase tracking-wider border-b border-gray-200 dark:border-slate-800 bg-gray-50 dark:bg-slate-900/60">
                  <th className="px-4 py-3">{at("Order ID")}</th>
                  <th className="px-4 py-3">{at("Gateway")}</th>
                  <th className="px-4 py-3">{at("User")}</th>
                  <th className="px-4 py-3">{at("Purpose")}</th>
                  <th className="px-4 py-3">{at("Reference")}</th>
                  <th className="px-4 py-3">{at("Amount")}</th>
                  <th className="px-4 py-3">{at("Status")}</th>
                  <th className="px-4 py-3">{at("Date")}</th>
                  <th className="px-4 py-3">{at("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className="border-b border-gray-100 dark:border-slate-800 last:border-0 hover:bg-gray-50 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs text-gray-500 dark:text-slate-400 max-w-[140px] truncate">{p.bogOrderId}</td>
                    <td className="px-4 py-3 text-xs font-semibold text-gray-600 dark:text-slate-300">{p.gateway === 'STRIPE' ? at("Stripe") : 'BOG'}</td>
                    <td className="px-4 py-3">
                      <div className="text-gray-900 dark:text-white">{p.user.name}</div>
                      <div className="text-xs text-gray-400 dark:text-slate-500">{p.user.email}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600 dark:text-slate-400">{PURPOSE_LABEL[p.purpose] ?? p.purpose}</td>
                    <td className="px-4 py-3 max-w-[180px] truncate">{p.courseTitle}</td>
                    <td className="px-4 py-3 font-semibold">
                      {formatGel(p.amount, p.currency)}
                      {(p.refundedAmount ?? 0) > 0 && (
                        <div className="text-[11px] font-normal text-purple-600 dark:text-purple-400">−{formatGel(p.refundedAmount, p.currency)} {at("refunded")}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded border shadow-[0_0_10px_-3px] ${STATUS_BADGE[p.status]}`}>{p.status.replace('_', ' ')}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 dark:text-slate-400">{new Date(p.createdAt).toLocaleDateString(adminLocale())}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        {(p.status === 'PENDING' || p.status === 'COMPLETED') && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => handleReverify(p.id, p.gateway)}
                            title={p.status === 'COMPLETED' ? at("Re-check with the gateway and retry fulfillment if it never completed (safe to run again — a no-op if everything already went through).") : undefined}
                            className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 disabled:opacity-60"
                          >
                            {at("Re-verify")}
                          </button>
                        )}
                        {(p.status === 'COMPLETED' || p.status === 'PARTIALLY_REFUNDED') && p.gateway === 'BOG' && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => setRefundTarget(p)}
                            className="text-xs font-medium text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 disabled:opacity-60"
                          >
                            {at("Refund")}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {refundTarget && <RefundPaymentDialog payment={refundTarget} onClose={() => setRefundTarget(null)} onRefunded={handleRefunded} />}
    </>
  );
}

export default function AdminFinancePage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN']}>
      <AdminLayout>
        <AdminFinanceDashboard />
      </AdminLayout>
    </AdminGuard>
  );
}
