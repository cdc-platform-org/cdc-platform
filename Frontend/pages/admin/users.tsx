import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { Users as UsersIcon, Clock, GraduationCap, Ban } from 'lucide-react';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import Toast from '../../src/components/shared/Toast';
import { useAuth } from '../../src/context/AuthContext';
import { useAdminLang } from '../../src/context/AdminLangContext';
import { adminDict } from '../../src/data/adminDict';
import { AdminUser } from '../../src/types/admin';
import {
  getAdminUsers,
  verifyGraduate,
  unverifyGraduate,
  setHrSpecialist,
  unsetHrSpecialist,
  banUser,
  unbanUser,
  sendAdminPasswordReset,
  updateUserRole,
  updateUserStatus,
  updateEducatorVip,
} from '../../src/services/adminService';
import { promoteToMentor, demoteFromMentor } from '../../src/services/adminMentorshipService';

import { adminLocale, at, atEnum } from '../../src/i18n/admin';
const STATUS_BADGE: Record<AdminUser['status'], string> = {
  PENDING_APPROVAL: 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/20 shadow-amber-400/30 dark:shadow-amber-500/20',
  APPROVED: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/20 shadow-emerald-400/30 dark:shadow-emerald-500/20',
  REJECTED: 'bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-slate-400 border-gray-200 dark:border-slate-700 shadow-transparent',
};

function StatCard({ label, value, icon: Icon, tint }: { label: string; value: number; icon: any; tint: string }) {
  return (
    <div className="bg-white/90 dark:bg-slate-900/70 backdrop-blur-md border border-gray-200/80 dark:border-white/10 shadow-md shadow-slate-200/40 dark:shadow-none rounded-xl p-5 flex items-center gap-4 transition-all duration-300 hover:border-cyan-400/50 hover:shadow-lg hover:shadow-cyan-500/10">
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${tint}`}>
        <Icon className="w-5 h-5" />
      </div>
      <div>
        <p className="text-xs font-medium text-gray-500 dark:text-slate-400">{label}</p>
        <p className="text-xl font-black text-gray-900 dark:text-white">{value.toLocaleString(adminLocale())}</p>
      </div>
    </div>
  );
}

const PAGE_DICT = {
  ka: {
    title: 'მომხმარებლების მართვა',
    subtitle: 'მოძებნეთ მომხმარებლები, მიანიჭეთ CDC კურსდამთავრებულის სტატუსი და დაბლოკეთ/გახსენით ანგარიშები.',
    totalUsers: 'სულ მომხმარებელი',
    bannedAccounts: 'დაბლოკილი ანგარიშები',
    tabAll: 'ყველა',
    tabStudents: 'სტუდენტები',
    tabClients: 'კლიენტები',
    tabAdmins: 'ადმინები',
    searchPlaceholder: 'ძებნა სახელით ან ელ. ფოსტით…',
    allStatuses: 'ყველა სტატუსი',
    statusPending: 'დასამტკიცებელი',
    statusApproved: 'დამტკიცებული',
    statusRejected: 'უარყოფილი',
    badges: 'ნიშნები',
    graduate: 'კურსდამთავრებული',
    banned: 'დაბლოკილი',
    removeBadge: 'ნიშნის მოხსნა',
    assignBadge: '🎓 ნიშნის მინიჭება',
    hrSpecialistBadge: 'HR სპეციალისტი',
    removeHrSpecialist: 'HR წვდომის მოხსნა',
    assignHrSpecialist: '🗂️ HR წვდომის მინიჭება',
    unban: 'განბლოკვა',
    ban: 'დაბლოკვა',
    resetPassword: 'პაროლის აღდგენა',
    toolAccess: 'ინსტრუმენტების წვდომა',
    promoteToMentor: 'მენტორის სტატუსის მინიჭება',
    removeMentor: 'მენტორის სტატუსის მოხსნა',
    mentorBadge: 'მენტორი',
    promoteConfirm: (name: string) => `დაუმატოთ „${name}“ მენტორის სტატუსი? ისინი საჯაროდ გამოჩნდებიან /mentors გვერდზე.`,
    demoteConfirm: (name: string) => `მოეხსნას „${name}“-ს მენტორის სტატუსი? ისინი გაქრებიან /mentors გვერდიდან.`,
    resetPasswordSuccess: 'პაროლის აღდგენის ბმული გაიგზავნა მომხმარებლის ელფოსტაზე',
    noUsers: 'მომხმარებელი ვერ მოიძებნა.',
    loadError: 'მომხმარებლების ჩატვირთვა ვერ მოხერხდა. სცადეთ ხელახლა.',
    actionError: 'მოქმედება ვერ შესრულდა. სცადეთ ხელახლა.',
    roleChangeConfirm: (name: string, role: string) => `შეეცვალოს „${name}“-ს როლი — ${role}?`,
    roleChangeSuccess: 'როლი განახლდა',
    statusChangeSuccess: 'სტატუსი განახლდა',
    rejectReasonPrompt: 'უარყოფის მიზეზი (არასავალდებულო):',
    // Mentor is deliberately not selectable from this generic dropdown — see
    // the JSX comment above the role <select> for why (preMentorRole
    // reversibility, handled only by the dedicated Promote/Demote buttons).
    roleMentorNote: 'მენტორის სტატუსის მისანიჭებლად გამოიყენეთ ქვედა ღილაკი',
    grantEducatorVip: '👑 Educator VIP მინიჭება',
    revokeEducatorVip: 'Educator VIP-ის მოხსნა',
    educatorVipBadge: 'Educator VIP',
  },
  en: {
    get title() { return at("User Management"); },
    get subtitle() { return at("Search users, assign CDC Graduate badges, and ban/unban accounts."); },
    totalUsers: 'Total Users',
    bannedAccounts: 'Banned Accounts',
    tabAll: 'All',
    tabStudents: 'Students',
    tabClients: 'Clients',
    tabAdmins: 'Admins',
    searchPlaceholder: 'Search by name or email…',
    allStatuses: 'All statuses',
    statusPending: 'Pending Approval',
    statusApproved: 'Approved',
    statusRejected: 'Rejected',
    badges: 'Badges',
    graduate: 'Graduate',
    banned: 'Banned',
    removeBadge: 'Remove Badge',
    assignBadge: '🎓 Assign Badge',
    hrSpecialistBadge: 'HR Specialist',
    removeHrSpecialist: 'Remove HR Access',
    assignHrSpecialist: '🗂️ Grant HR Access',
    unban: 'Unban',
    ban: 'Ban',
    resetPassword: 'Reset Password',
    toolAccess: 'Tool access',
    promoteToMentor: 'Promote to Mentor',
    removeMentor: 'Remove Mentor status',
    mentorBadge: 'Mentor',
    promoteConfirm: (name: string) => `Promote "${name}" to Mentor? They will become publicly visible on /mentors.`,
    demoteConfirm: (name: string) => `Remove "${name}"'s Mentor status? They will disappear from /mentors.`,
    resetPasswordSuccess: 'Password reset link sent to the user\'s email',
    noUsers: 'No users match your search.',
    loadError: 'Unable to load users. Please try again.',
    actionError: 'Action failed. Please try again.',
    roleChangeConfirm: (name: string, role: string) => `Change "${name}"'s role to ${role}?`,
    roleChangeSuccess: 'Role updated',
    statusChangeSuccess: 'Status updated',
    rejectReasonPrompt: 'Rejection reason (optional):',
    roleMentorNote: 'Use the button below to grant/remove Mentor status',
    grantEducatorVip: '👑 Grant Educator VIP',
    revokeEducatorVip: 'Revoke Educator VIP',
    educatorVipBadge: 'Educator VIP',
  },
} as const;

function UserManagement() {
  const { user: viewer } = useAuth();
  const { lang } = useAdminLang();
  const t = adminDict[lang === 'ka' ? 'ka' : 'en'];
  const p = PAGE_DICT[lang === 'ka' ? 'ka' : 'en'];
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<AdminUser['status'] | ''>('');
  const [roleTab, setRoleTab] = useState<'all' | 'Student' | 'Client' | 'Admin'>('all');
  const [actioningId, setActioningId] = useState<string | null>(null);
  // Generalized from the password-reset-only toast this replaced — any
  // action that wants a brief confirmation (reset link sent, role/status
  // updated) sets a message here instead of each having its own boolean.
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (message: string) => {
    setToastMessage(message);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => setToastMessage(null), 4000);
  };

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    };
  }, []);

  // Only ADMIN/SUPER_ADMIN can approve/reject/badge — mirrors the backend's
  // requireAdminRole('SUPER_ADMIN','MANAGER') on those specific routes.
  const canManageContent = viewer?.adminRole === 'SUPER_ADMIN' || viewer?.adminRole === 'MANAGER';
  // Mirrors the backend's requireAdminRole('SUPER_ADMIN', 'MANAGER') on both
  // POST /mentors/promote and POST /mentors/:userId/demote — same tier as
  // canManageContent above, kept as its own flag since it gates a distinct
  // action (role change) rather than content moderation.
  const canPromoteToMentor = viewer?.adminRole === 'SUPER_ADMIN' || viewer?.adminRole === 'MANAGER';

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminUsers(statusFilter || undefined);
      setUsers(data);
    } catch {
      setError(p.loadError);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, p.loadError]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const overviewStats = useMemo(
    () => ({
      total: users.length,
      pending: users.filter((u) => u.status === 'PENDING_APPROVAL').length,
      graduates: users.filter((u) => u.isVerifiedGraduate).length,
      banned: users.filter((u) => u.isBanned).length,
    }),
    [users]
  );

  const tabCounts = useMemo(
    () => ({
      all: users.length,
      Student: users.filter((u) => u.role === 'Student').length,
      Client: users.filter((u) => u.role === 'Client').length,
      Admin: users.filter((u) => !!u.adminRole).length,
    }),
    [users]
  );

  const filteredUsers = useMemo(() => {
    let result = users;
    if (roleTab === 'Student') result = result.filter((u) => u.role === 'Student');
    else if (roleTab === 'Client') result = result.filter((u) => u.role === 'Client');
    else if (roleTab === 'Admin') result = result.filter((u) => !!u.adminRole);

    const q = search.trim().toLowerCase();
    if (!q) return result;
    return result.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
  }, [users, search, roleTab]);

  const runAction = async (userId: string, action: () => Promise<AdminUser>) => {
    setActioningId(userId);
    setError(null);
    try {
      const updated = await action();
      setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
    } catch (err: any) {
      setError(err?.response?.data?.message ?? p.actionError);
    } finally {
      setActioningId(null);
    }
  };

  // Same "merge one field, don't replace the row" reasoning as
  // handlePromote below — updateEducatorVip only returns {id,
  // educatorVipActive}, not a full AdminUser.
  const handleToggleEducatorVip = async (u: AdminUser) => {
    setActioningId(u.id);
    setError(null);
    try {
      const { educatorVipActive } = await updateEducatorVip(u.id, !u.educatorVipActive);
      setUsers((prev) => prev.map((row) => (row.id === u.id ? { ...row, educatorVipActive } : row)));
    } catch (err: any) {
      setError(err?.response?.data?.message ?? p.actionError);
    } finally {
      setActioningId(null);
    }
  };

  // Separate from runAction — promoteToMentor/demoteFromMentor return a
  // MentorProfile/DemoteMentorResult, not an AdminUser, so only the one
  // field that actually changed (role) is merged into the existing row
  // rather than replacing it wholesale.
  const handlePromote = async (u: AdminUser) => {
    if (!window.confirm(p.promoteConfirm(u.name))) return;
    setActioningId(u.id);
    setError(null);
    try {
      await promoteToMentor(u.id);
      setUsers((prev) => prev.map((row) => (row.id === u.id ? { ...row, role: 'Mentor' } : row)));
    } catch (err: any) {
      setError(err?.response?.data?.message ?? p.actionError);
    } finally {
      setActioningId(null);
    }
  };

  const handleDemote = async (u: AdminUser) => {
    if (!window.confirm(p.demoteConfirm(u.name))) return;
    setActioningId(u.id);
    setError(null);
    try {
      const { role } = await demoteFromMentor(u.id);
      setUsers((prev) => prev.map((row) => (row.id === u.id ? { ...row, role } : row)));
    } catch (err: any) {
      setError(err?.response?.data?.message ?? p.actionError);
    } finally {
      setActioningId(null);
    }
  };

  // Also separate from runAction — this endpoint returns no user data (it
  // only ever sends a reset-link email, see adminService.sendAdminPasswordReset),
  // so there's nothing to merge back into the row; success is a toast, not a
  // row update. On failure the full response is logged to the console so a
  // misconfigured RESEND_API_KEY (or any other backend-side cause) is visible
  // without needing separate access to server logs.
  const handleResetPassword = async (u: AdminUser) => {
    setActioningId(u.id);
    setError(null);
    try {
      await sendAdminPasswordReset(u.id);
      showToast(p.resetPasswordSuccess);
    } catch (err: any) {
      console.error('[admin] password reset failed for', u.id, '—', err?.response?.status, err?.response?.data ?? err);
      setError(err?.response?.data?.message ?? p.actionError);
    } finally {
      setActioningId(null);
    }
  };

  // Role dropdown — Mentor is deliberately excluded from the selectable
  // options (see the <select> JSX comment below): promoteToMentor/
  // demoteFromMentor track preMentorRole for a reversible demote, which a
  // raw role write here would silently lose.
  const handleRoleChange = async (u: AdminUser, role: AdminUser['role']) => {
    if (role === u.role) return;
    if (!window.confirm(p.roleChangeConfirm(u.name, role))) return;
    setActioningId(u.id);
    setError(null);
    try {
      const updated = await updateUserRole(u.id, role);
      setUsers((prev) => prev.map((row) => (row.id === u.id ? updated : row)));
      showToast(p.roleChangeSuccess);
    } catch (err: any) {
      setError(err?.response?.data?.message ?? p.actionError);
    } finally {
      setActioningId(null);
    }
  };

  const handleStatusChange = async (u: AdminUser, status: AdminUser['status']) => {
    if (status === u.status) return;
    const reason = status === 'REJECTED' ? window.prompt(p.rejectReasonPrompt) ?? undefined : undefined;
    setActioningId(u.id);
    setError(null);
    try {
      const updated = await updateUserStatus(u.id, status, reason);
      setUsers((prev) => prev.map((row) => (row.id === u.id ? updated : row)));
      showToast(p.statusChangeSuccess);
    } catch (err: any) {
      setError(err?.response?.data?.message ?? p.actionError);
    } finally {
      setActioningId(null);
    }
  };

  return (
    <>
      <Head>
        <title>{at("User Management | Admin")}</title>
      </Head>
      <div>
        <div className="mb-6">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">{p.title}</h1>
          <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">{p.subtitle}</p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <StatCard label={p.totalUsers} value={overviewStats.total} icon={UsersIcon} tint="bg-cyan-50 dark:bg-cyan-500/10 text-cyan-600 dark:text-cyan-400" />
          <StatCard label={p.statusPending} value={overviewStats.pending} icon={Clock} tint="bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400" />
          <StatCard label={p.graduate} value={overviewStats.graduates} icon={GraduationCap} tint="bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400" />
          <StatCard label={p.bannedAccounts} value={overviewStats.banned} icon={Ban} tint="bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400" />
        </div>

        <div className="flex gap-1.5 mb-5 border-b border-gray-200 dark:border-slate-800">
          {([
            ['all', p.tabAll],
            ['Student', p.tabStudents],
            ['Client', p.tabClients],
            ['Admin', p.tabAdmins],
          ] as const).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setRoleTab(tab)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors bg-transparent cursor-pointer ${
                roleTab === tab
                  ? 'border-cyan-500 text-cyan-700 dark:text-cyan-400'
                  : 'border-transparent text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200'
              }`}
            >
              {label} <span className="text-xs text-gray-400 dark:text-slate-500">({tabCounts[tab]})</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={p.searchPlaceholder}
            className="flex-1 rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white dark:placeholder-slate-500 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as AdminUser['status'] | '')}
            className="rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500"
          >
            <option value="">{p.allStatuses}</option>
            <option value="PENDING_APPROVAL">{p.statusPending}</option>
            <option value="APPROVED">{p.statusApproved}</option>
            <option value="REJECTED">{p.statusRejected}</option>
          </select>
        </div>

        {error && (
          <div className="mb-5 rounded-lg bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 px-4 py-3 text-sm text-red-700 dark:text-red-400">{error}</div>
        )}

        {loading ? (
          <p className="text-sm text-gray-400 dark:text-slate-500">{t.common.loading}</p>
        ) : filteredUsers.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-slate-400">{p.noUsers}</p>
        ) : (
          <div className="bg-white/90 dark:bg-slate-900/70 backdrop-blur-md rounded-2xl border border-gray-200/80 dark:border-white/10 shadow-md shadow-slate-200/40 dark:shadow-none overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-gray-500 dark:text-slate-400 border-b border-gray-100 dark:border-slate-800 bg-gray-50 dark:bg-slate-900/60">
                    <th className="px-4 py-3 font-medium">{t.common.user}</th>
                    <th className="px-4 py-3 font-medium">{atEnum(t.common.role)}</th>
                    <th className="px-4 py-3 font-medium">{atEnum(t.common.status)}</th>
                    <th className="px-4 py-3 font-medium">{p.badges}</th>
                    <th className="px-4 py-3 font-medium text-right">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-slate-800">
                  {filteredUsers.map((u) => {
                    const isActioning = actioningId === u.id;
                    return (
                      <tr key={u.id} className="hover:bg-gray-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-medium text-gray-900 dark:text-white">{u.name}</div>
                          <div className="text-xs text-gray-400 dark:text-slate-500">{u.email}</div>
                        </td>
                        <td className="px-4 py-3 text-gray-600 dark:text-slate-300">
                          {/* Mentor is never a selectable option here — promoteToMentor/
                              demoteFromMentor track preMentorRole so a later demote can
                              restore Student/Client correctly; a raw role write from this
                              generic dropdown would silently lose that. Granting/revoking
                              SuperAdmin is also only ever offered to a SUPER_ADMIN viewer,
                              matching the backend's own extra gate on that specific value. */}
                          {canManageContent && u.id !== viewer?.id && u.role !== 'Mentor' && (u.role !== 'SuperAdmin' || viewer?.adminRole === 'SUPER_ADMIN') ? (
                            <select
                              disabled={isActioning}
                              value={u.role}
                              onChange={(e) => handleRoleChange(u, e.target.value as AdminUser['role'])}
                              className="rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-cyan-500 disabled:opacity-50"
                            >
                              <option value="Student">{at("Student")}</option>
                              <option value="Client">{at("Client")}</option>
                              {viewer?.adminRole === 'SUPER_ADMIN' && <option value="SuperAdmin">{at("SuperAdmin")}</option>}
                            </select>
                          ) : (
                            <>
                              {atEnum(u.role)}
                              {canManageContent && u.role === 'Mentor' && (
                                <p className="text-[10px] text-gray-400 dark:text-slate-500 mt-0.5">{p.roleMentorNote}</p>
                              )}
                            </>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {canManageContent && u.id !== viewer?.id ? (
                            <select
                              disabled={isActioning}
                              value={u.status}
                              onChange={(e) => handleStatusChange(u, e.target.value as AdminUser['status'])}
                              className={`text-xs font-medium px-2 py-1 rounded-full border shadow-[0_0_10px_-3px] focus:outline-none focus:ring-2 focus:ring-cyan-500 disabled:opacity-50 ${STATUS_BADGE[u.status]}`}
                            >
                              <option value="PENDING_APPROVAL">{p.statusPending}</option>
                              <option value="APPROVED">{p.statusApproved}</option>
                              <option value="REJECTED">{p.statusRejected}</option>
                            </select>
                          ) : (
                            <span
                              className={`text-xs font-medium px-2 py-0.5 rounded-full border shadow-[0_0_10px_-3px] ${STATUS_BADGE[u.status]}`}
                            >
                              {u.status === 'PENDING_APPROVAL' ? p.statusPending : u.status === 'APPROVED' ? p.statusApproved : p.statusRejected}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {u.isVerifiedGraduate && (
                              <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-50 to-blue-50 dark:from-amber-500/10 dark:to-blue-500/10 border border-amber-300 dark:border-amber-500/30 text-blue-900 dark:text-amber-300">
                                🎓 {p.graduate}
                              </span>
                            )}
                            {u.isBanned && (
                              <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-400">
                                🚫 {p.banned}
                              </span>
                            )}
                            {u.role === 'Mentor' && (
                              <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/20 text-purple-700 dark:text-purple-300">
                                🧑‍🏫 {p.mentorBadge}
                              </span>
                            )}
                            {u.educatorVipActive && (
                              <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-amber-700 dark:text-amber-400">
                                👑 {p.educatorVipBadge}
                              </span>
                            )}
                            {u.adminRole && (
                              <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/20 text-indigo-700 dark:text-indigo-300">
                                {u.adminRole.replace('_', ' ')}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-2 justify-end">
                            {canManageContent && u.role === 'Student' && (
                              <button
                                disabled={isActioning}
                                onClick={() =>
                                  runAction(u.id, () =>
                                    u.isVerifiedGraduate ? unverifyGraduate(u.id) : verifyGraduate(u.id)
                                  )
                                }
                                className="text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:text-indigo-800 dark:hover:text-indigo-200 bg-indigo-50 dark:bg-indigo-500/10 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 px-2.5 py-1 rounded-lg disabled:opacity-50"
                              >
                                {u.isVerifiedGraduate ? p.removeBadge : p.assignBadge}
                              </button>
                            )}
                            {canManageContent && (
                              <button
                                disabled={isActioning}
                                onClick={() =>
                                  runAction(u.id, () =>
                                    u.isHrSpecialist ? unsetHrSpecialist(u.id) : setHrSpecialist(u.id)
                                  )
                                }
                                className="text-xs font-medium text-teal-700 dark:text-teal-300 hover:text-teal-800 dark:hover:text-teal-200 bg-teal-50 dark:bg-teal-500/10 hover:bg-teal-100 dark:hover:bg-teal-500/20 px-2.5 py-1 rounded-lg disabled:opacity-50"
                              >
                                {u.isHrSpecialist ? p.removeHrSpecialist : p.assignHrSpecialist}
                              </button>
                            )}
                            {canPromoteToMentor && (u.role === 'Student' || u.role === 'Client' || u.role === 'Mentor') && (
                              <button
                                disabled={isActioning}
                                onClick={() => (u.role === 'Mentor' ? handleDemote(u) : handlePromote(u))}
                                className="text-xs font-medium text-purple-700 dark:text-purple-300 hover:text-purple-800 dark:hover:text-purple-200 bg-purple-50 dark:bg-purple-500/10 hover:bg-purple-100 dark:hover:bg-purple-500/20 px-2.5 py-1 rounded-lg disabled:opacity-50"
                              >
                                {u.role === 'Mentor' ? p.removeMentor : p.promoteToMentor}
                              </button>
                            )}
                            {u.id !== viewer?.id && (
                              <button
                                disabled={isActioning}
                                onClick={() =>
                                  runAction(u.id, () => (u.isBanned ? unbanUser(u.id) : banUser(u.id)))
                                }
                                className={`text-xs font-medium px-2.5 py-1 rounded-lg disabled:opacity-50 ${
                                  u.isBanned
                                    ? 'text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 hover:bg-emerald-100 dark:hover:bg-emerald-500/20'
                                    : 'text-rose-700 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20'
                                }`}
                              >
                                {u.isBanned ? p.unban : p.ban}
                              </button>
                            )}
                            <button
                              disabled={isActioning}
                              onClick={() => handleToggleEducatorVip(u)}
                              className={`text-xs font-medium px-2.5 py-1 rounded-lg disabled:opacity-50 ${
                                u.educatorVipActive
                                  ? 'text-rose-700 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20'
                                  : 'text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 bg-amber-50 dark:bg-amber-500/10 hover:bg-amber-100 dark:hover:bg-amber-500/20'
                              }`}
                            >
                              {u.educatorVipActive ? p.revokeEducatorVip : p.grantEducatorVip}
                            </button>
                            <Link
                              href={`/admin/users/${u.id}`}
                              className="text-xs font-medium text-cyan-700 dark:text-cyan-300 hover:text-cyan-800 dark:hover:text-cyan-200 bg-cyan-50 dark:bg-cyan-500/10 hover:bg-cyan-100 dark:hover:bg-cyan-500/20 px-2.5 py-1 rounded-lg"
                              data-testid="user-tool-access-link"
                            >
                              {p.toolAccess}
                            </Link>
                            <button
                              disabled={isActioning}
                              onClick={() => handleResetPassword(u)}
                              className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-2.5 py-1 rounded-lg disabled:opacity-50"
                            >
                              {p.resetPassword}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      {toastMessage && <Toast message={toastMessage} />}
    </>
  );
}

export default function AdminUsersPage() {
  return (
    <AdminGuard>
      <AdminLayout>
        <UserManagement />
      </AdminLayout>
    </AdminGuard>
  );
}
