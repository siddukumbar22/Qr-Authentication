import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileSearch,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  QrCode,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { DashboardLayout, SidebarTab } from '../layouts/DashboardLayout';
import { StatusBadge } from '../components/StatusBadge';
import { formatIndiaDate, formatIndiaDateTime } from '../utils/dateTime';
import {
  adminApi,
  AdminAuthLogItem,
  AdminDashboardStats,
  AdminOTPRecordItem,
  AdminQRChallengeItem,
  AdminUserItem,
  ApiError,
  userApi,
} from '../services/api';

const ADMIN_TABS: SidebarTab[] = [
  { id: 'overview', label: 'Dashboard Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: 'users', label: 'Manage Users', icon: <Users className="h-4 w-4" /> },
  { id: 'logs', label: 'Authentication Logs', icon: <FileSearch className="h-4 w-4" /> },
  { id: 'qr', label: 'QR Challenge Records', icon: <QrCode className="h-4 w-4" /> },
  { id: 'otp', label: 'OTP Verification Records', icon: <KeyRound className="h-4 w-4" /> },
  { id: 'monitoring', label: 'Security Monitoring', icon: <ShieldAlert className="h-4 w-4" /> },
  { id: 'security', label: 'Security Settings', icon: <Lock className="h-4 w-4" /> },
];

export const AdminDashboardPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState('overview');
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);

  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [selectedUser, setSelectedUser] = useState<AdminUserItem | null>(null);

  const [logs, setLogs] = useState<AdminAuthLogItem[]>([]);
  const [logsTotal, setLogsTotal] = useState(0);
  const [logSearch, setLogSearch] = useState('');
  const [logStatus, setLogStatus] = useState('');
  const [logPage, setLogPage] = useState(1);

  const [qrs, setQrs] = useState<AdminQRChallengeItem[]>([]);
  const [qrsTotal, setQrsTotal] = useState(0);
  const [qrFilter, setQrFilter] = useState('');
  const [qrPage, setQrPage] = useState(1);

  const [otps, setOtps] = useState<AdminOTPRecordItem[]>([]);
  const [otpsTotal, setOtpsTotal] = useState(0);
  const [otpFilter, setOtpFilter] = useState('');
  const [otpPage, setOtpPage] = useState(1);

  const [monitoring, setMonitoring] = useState<{
    suspicious_ips: { ip_address: string; failure_count: number }[];
    recent_failures: AdminAuthLogItem[];
  } | null>(null);

  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '', confirm_password: '' });
  const [showPasswords, setShowPasswords] = useState(false);
  const [pwLoading, setPwLoading] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadStats = useCallback(async () => {
    const data = await adminApi.dashboard();
    setStats(data);
  }, []);

  const loadUsers = useCallback(async (page = userPage, search = userSearch, status = userStatusFilter) => {
    const res = await adminApi.users({ page, page_size: 8, search: search || undefined, status_filter: status || undefined });
    setUsers(res.items);
    setUsersTotal(res.total);
  }, [userPage, userSearch, userStatusFilter]);

  const loadLogs = useCallback(async (page = logPage, search = logSearch, status = logStatus) => {
    const res = await adminApi.logs({ page, page_size: 10, search: search || undefined, status_filter: status || undefined });
    setLogs(res.items);
    setLogsTotal(res.total);
  }, [logPage, logSearch, logStatus]);

  const loadQrs = useCallback(async (page = qrPage, status = qrFilter) => {
    const res = await adminApi.qrChallenges({ page, page_size: 10, status_filter: status || undefined });
    setQrs(res.items);
    setQrsTotal(res.total);
  }, [qrPage, qrFilter]);

  const loadOtps = useCallback(async (page = otpPage, verified = otpFilter) => {
    const res = await adminApi.otpRecords({ page, page_size: 10, is_verified: verified || undefined });
    setOtps(res.items);
    setOtpsTotal(res.total);
  }, [otpPage, otpFilter]);

  const loadMonitoring = useCallback(async () => {
    const res = await adminApi.securityMonitoring();
    setStats(res.stats);
    setMonitoring({ suspicious_ips: res.suspicious_ips, recent_failures: res.recent_failures });
  }, []);

  useEffect(() => {
    loadStats();
    loadUsers(1, '', '');
    loadLogs(1, '', '');
    loadQrs(1, '');
    loadOtps(1, '');
    loadMonitoring();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleUserStatus = async (u: AdminUserItem) => {
    const updated = await adminApi.toggleUserStatus(u.id, !u.is_active);
    setUsers((prev) => prev.map((item) => (item.id === u.id ? { ...item, is_active: updated.is_active } : item)));
    if (selectedUser?.id === u.id) {
      setSelectedUser({ ...selectedUser, is_active: updated.is_active });
    }
    loadStats();
  };

  const passwordChecks = [
    { label: 'At least 8 characters', ok: pwForm.new_password.length >= 8 },
    { label: 'Uppercase & lowercase letters', ok: /[A-Z]/.test(pwForm.new_password) && /[a-z]/.test(pwForm.new_password) },
    { label: 'At least one number', ok: /\d/.test(pwForm.new_password) },
    { label: 'At least one special character', ok: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(pwForm.new_password) },
  ];

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwFeedback(null);

    if (pwForm.new_password !== pwForm.confirm_password) {
      setPwFeedback({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setPwLoading(true);
    try {
      const res = await userApi.changePassword(pwForm);
      setPwForm({ current_password: '', new_password: '', confirm_password: '' });
      setPwFeedback({ type: 'success', text: res.message });
    } catch (err) {
      setPwFeedback({ type: 'error', text: err instanceof ApiError ? err.message : 'Failed to update password.' });
    } finally {
      setPwLoading(false);
    }
  };

  return (
    <DashboardLayout
      title="Administrator Security Console"
      subtitle="Role-protected governance for users, QR challenges, OTP verifications, and audit logs"
      tabs={ADMIN_TABS}
      activeTab={activeTab}
      onTabChange={(tab) => {
        setPwFeedback(null);
        setActiveTab(tab);
      }}
    >
      {activeTab === 'overview' && stats && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="glass-panel p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Registered Users</p>
              <p className="mt-2 text-3xl font-bold text-slate-900 dark:text-white">{stats.total_registered_users}</p>
              <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">{stats.active_users} active</p>
            </div>
            <div className="glass-panel p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Successful Logins</p>
              <p className="mt-2 text-3xl font-bold text-emerald-600 dark:text-emerald-400">{stats.successful_logins}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Verified QR + OTP</p>
            </div>
            <div className="glass-panel p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Failed Login Attempts</p>
              <p className="mt-2 text-3xl font-bold text-rose-600 dark:text-rose-400">{stats.failed_login_attempts}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Blocked / rejected events</p>
            </div>
            <div className="glass-panel p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Expired QR Challenges</p>
              <p className="mt-2 text-3xl font-bold text-apricot-500 dark:text-apricot-300">{stats.expired_qr_challenges}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">120s TTL lapsed</p>
            </div>
            <div className="glass-panel p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Active Sessions</p>
              <p className="mt-2 text-3xl font-bold text-electric-600 dark:text-electric-400">{stats.active_sessions}</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Non-revoked cookies</p>
            </div>
          </div>

          <div className="glass-panel p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Latest Authentication Events</h2>
              <Activity className="h-4 w-4 text-apricot-500 dark:text-apricot-300" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="py-2.5 pr-4">User Email</th>
                    <th className="py-2.5 pr-4">Event</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">IP</th>
                    <th className="py-2.5">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/70">
                  {logs.slice(0, 6).map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 pr-4 text-slate-700 dark:text-slate-200">{l.user_email || l.user_id || '-'}</td>
                      <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-white">{l.event_type}</td>
                      <td className="py-2.5 pr-4">
                        <StatusBadge status={l.status} />
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-slate-500 dark:text-slate-400">{l.ip_address || '-'}</td>
                      <td className="py-2.5 text-xs text-slate-500 dark:text-slate-400">{formatIndiaDateTime(l.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'users' && (
        <div className="glass-panel p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search by name, email, or phone..."
                className="input-field pl-10"
                value={userSearch}
                onChange={(e) => {
                  setUserSearch(e.target.value);
                  setUserPage(1);
                  loadUsers(1, e.target.value, userStatusFilter);
                }}
              />
            </div>
            <select
              className="input-field w-auto"
              value={userStatusFilter}
              onChange={(e) => {
                setUserStatusFilter(e.target.value);
                setUserPage(1);
                loadUsers(1, userSearch, e.target.value);
              }}
            >
              <option value="">All Accounts</option>
              <option value="active">Active Only</option>
              <option value="inactive">Deactivated Only</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-3 pr-4">User</th>
                  <th className="py-3 pr-4">Role</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">Registered</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/70">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-slate-900 dark:text-white">{u.full_name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{u.email}</p>
                    </td>
                    <td className="py-3 pr-4 capitalize text-slate-600 dark:text-slate-300">{u.role}</td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={u.is_active ? 'active' : 'inactive'} />
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-500 dark:text-slate-400">
                      {formatIndiaDate(u.created_at)}
                    </td>
                    <td className="py-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => setSelectedUser(u)}
                        className="btn-secondary py-1.5 px-3 text-xs"
                      >
                        Details
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleUserStatus(u)}
                        className={`btn-secondary py-1.5 px-3 text-xs ${
                          u.is_active
                            ? 'border-rose-300 text-rose-600 dark:border-rose-500/40 dark:text-rose-300'
                            : 'border-emerald-300 text-emerald-600 dark:border-emerald-500/40 dark:text-emerald-300'
                        }`}
                      >
                        {u.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total users: {usersTotal}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={userPage <= 1}
                onClick={() => {
                  const p = userPage - 1;
                  setUserPage(p);
                  loadUsers(p, userSearch, userStatusFilter);
                }}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={userPage * 8 >= usersTotal}
                onClick={() => {
                  const p = userPage + 1;
                  setUserPage(p);
                  loadUsers(p, userSearch, userStatusFilter);
                }}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Next
              </button>
            </div>
          </div>

          {selectedUser && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm dark:bg-black/70">
              <div className="glass-panel w-full max-w-md p-6">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">User Account Details</h3>
                  <button
                    type="button"
                    onClick={() => setSelectedUser(null)}
                    className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <dl className="mt-4 space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-slate-500 dark:text-slate-400">Full Name</dt>
                    <dd className="text-slate-900 dark:text-white font-medium">{selectedUser.full_name}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500 dark:text-slate-400">Email</dt>
                    <dd className="text-slate-900 dark:text-white">{selectedUser.email}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500 dark:text-slate-400">Mobile</dt>
                    <dd className="text-slate-900 dark:text-white">{selectedUser.mobile_number}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500 dark:text-slate-400">Role</dt>
                    <dd className="capitalize text-slate-900 dark:text-white">{selectedUser.role}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500 dark:text-slate-400">Failed Attempts</dt>
                    <dd className="text-rose-600 dark:text-rose-300 font-semibold">{selectedUser.failed_attempts}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500 dark:text-slate-400">Last Login</dt>
                    <dd className="text-slate-600 dark:text-slate-300 text-xs">
                      {selectedUser.last_login_at ? formatIndiaDateTime(selectedUser.last_login_at) : 'Never'}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'logs' && (
        <div className="glass-panel p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search email, user ID, IP, or reason..."
                className="input-field pl-10"
                value={logSearch}
                onChange={(e) => {
                  setLogSearch(e.target.value);
                  setLogPage(1);
                  loadLogs(1, e.target.value, logStatus);
                }}
              />
            </div>
            <select
              className="input-field w-auto"
              value={logStatus}
              onChange={(e) => {
                setLogStatus(e.target.value);
                setLogPage(1);
                loadLogs(1, logSearch, e.target.value);
              }}
            >
              <option value="">All Statuses</option>
              <option value="success">Success</option>
              <option value="failure">Failure</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-3 pr-4">User Email / ID</th>
                  <th className="py-3 pr-4">Event Type</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">IP Address</th>
                  <th className="py-3 pr-4">Failure Reason</th>
                  <th className="py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/70">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-3 pr-4 text-slate-700 dark:text-slate-200">{l.user_email || l.user_id || '-'}</td>
                    <td className="py-3 pr-4 font-medium text-slate-900 dark:text-white">{l.event_type}</td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={l.status} />
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-600 dark:text-slate-300">{l.ip_address || '-'}</td>
                    <td className="py-3 pr-4 text-xs text-slate-500 dark:text-slate-400">{l.failure_reason || '-'}</td>
                    <td className="py-3 text-xs text-slate-500 dark:text-slate-400">{formatIndiaDateTime(l.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total logs: {logsTotal}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={logPage <= 1}
                onClick={() => {
                  const p = logPage - 1;
                  setLogPage(p);
                  loadLogs(p, logSearch, logStatus);
                }}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={logPage * 10 >= logsTotal}
                onClick={() => {
                  const p = logPage + 1;
                  setLogPage(p);
                  loadLogs(p, logSearch, logStatus);
                }}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'qr' && (
        <div className="glass-panel p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">QR Challenge Records</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Only masked SHA-256 prefixes are displayed; raw QR secrets are never stored or exposed.</p>
            </div>
            <select
              className="input-field w-auto"
              value={qrFilter}
              onChange={(e) => {
                setQrFilter(e.target.value);
                setQrPage(1);
                loadQrs(1, e.target.value);
              }}
            >
              <option value="">All States</option>
              <option value="pending">Pending</option>
              <option value="verified">Verified</option>
              <option value="consumed">Consumed</option>
              <option value="expired">Expired</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-3 pr-4">User Email</th>
                  <th className="py-3 pr-4">Challenge Digest Prefix</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">Created</th>
                  <th className="py-3">Expires</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/70">
                {qrs.map((q) => (
                  <tr key={q.id}>
                    <td className="py-3 pr-4 text-slate-900 dark:text-white">{q.user_email}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-apricot-500 dark:text-apricot-300">{q.challenge_ref_prefix}</td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={q.status} />
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-500 dark:text-slate-400">{formatIndiaDateTime(q.created_at)}</td>
                    <td className="py-3 text-xs text-slate-500 dark:text-slate-400">{formatIndiaDateTime(q.expires_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total challenges: {qrsTotal}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={qrPage <= 1}
                onClick={() => {
                  const p = qrPage - 1;
                  setQrPage(p);
                  loadQrs(p, qrFilter);
                }}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={qrPage * 10 >= qrsTotal}
                onClick={() => {
                  const p = qrPage + 1;
                  setQrPage(p);
                  loadQrs(p, qrFilter);
                }}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'otp' && (
        <div className="glass-panel p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">OTP Verification Records</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Raw OTP digits and cryptographic verifiers are strictly excluded from admin views.</p>
            </div>
            <select
              className="input-field w-auto"
              value={otpFilter}
              onChange={(e) => {
                setOtpFilter(e.target.value);
                setOtpPage(1);
                loadOtps(1, e.target.value);
              }}
            >
              <option value="">All Records</option>
              <option value="true">Verified Only</option>
              <option value="false">Unverified Only</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-3 pr-4">User Email</th>
                  <th className="py-3 pr-4">Challenge ID</th>
                  <th className="py-3 pr-4">Attempts</th>
                  <th className="py-3 pr-4">Verified</th>
                  <th className="py-3">Expires</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/70">
                {otps.map((o) => (
                  <tr key={o.id}>
                    <td className="py-3 pr-4 text-slate-900 dark:text-white">{o.user_email}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-600 dark:text-slate-300">{o.challenge_id.slice(0, 12)}...</td>
                    <td className="py-3 pr-4 text-slate-700 dark:text-slate-200">{o.attempts} / 5</td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={o.is_verified ? 'verified' : 'pending'} />
                    </td>
                    <td className="py-3 text-xs text-slate-500 dark:text-slate-400">{formatIndiaDateTime(o.expires_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total records: {otpsTotal}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={otpPage <= 1}
                onClick={() => {
                  const p = otpPage - 1;
                  setOtpPage(p);
                  loadOtps(p, otpFilter);
                }}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={otpPage * 10 >= otpsTotal}
                onClick={() => {
                  const p = otpPage + 1;
                  setOtpPage(p);
                  loadOtps(p, otpFilter);
                }}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'monitoring' && monitoring && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="glass-panel p-6">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Failed Auth Sources (24h)</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">IP addresses ranked by rejected login, QR, or OTP attempts.</p>
            <div className="mt-4 space-y-2.5">
              {monitoring.suspicious_ips.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">No suspicious failures recorded in the last 24 hours.</p>
              ) : (
                monitoring.suspicious_ips.map((entry) => (
                  <div
                    key={entry.ip_address}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm dark:border-slate-800 dark:bg-navy-950/70"
                  >
                    <span className="font-mono text-slate-900 dark:text-white">{entry.ip_address}</span>
                    <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30">
                      {entry.failure_count} failure(s)
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="glass-panel p-6">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Recent Security Rejections</h2>
            <div className="mt-4 space-y-2.5">
              {monitoring.recent_failures.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">No recent failure events.</p>
              ) : (
                monitoring.recent_failures.map((f) => (
                  <div
                    key={f.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-navy-950/70"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-rose-700 dark:text-rose-300">{f.event_type}</span>
                      <span className="text-slate-500">{formatIndiaDateTime(f.created_at)}</span>
                    </div>
                    <p className="mt-1 text-slate-700 dark:text-slate-300">{f.failure_reason || 'Rejected'}</p>
                    <p className="mt-1 text-slate-500">
                      Account: {f.user_email || 'Unknown'} · IP: {f.ip_address}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'security' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="glass-panel p-6 sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">Change Administrator Password</h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Update your temporary or current password. Stored securely with Argon2id.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPasswords((p) => !p)}
                className="btn-secondary py-1.5 px-3 text-xs shrink-0"
                aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
              >
                {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showPasswords ? 'Hide' : 'Show'}
              </button>
            </div>

            {pwFeedback && (
              <div
                className={`mt-5 flex items-center gap-2.5 rounded-xl border p-3.5 text-sm ${
                  pwFeedback.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200'
                    : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200'
                }`}
              >
                {pwFeedback.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                )}
                <span>{pwFeedback.text}</span>
              </div>
            )}

            <form onSubmit={handlePasswordChange} className="mt-6 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Current Password
                </label>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  className="input-field"
                  placeholder="Enter your current password"
                  value={pwForm.current_password}
                  onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  New Password
                </label>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  className="input-field"
                  placeholder="Create a strong new password"
                  value={pwForm.new_password}
                  onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })}
                />
                <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-xs">
                  {passwordChecks.map((chk) => (
                    <div
                      key={chk.label}
                      className={`flex items-center gap-1.5 ${chk.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                      <span>{chk.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Confirm New Password
                </label>
                <input
                  type={showPasswords ? 'text' : 'password'}
                  required
                  className="input-field"
                  placeholder="Re-enter your new password"
                  value={pwForm.confirm_password}
                  onChange={(e) => setPwForm({ ...pwForm, confirm_password: e.target.value })}
                />
              </div>

              <button type="submit" disabled={pwLoading} className="btn-primary w-full sm:w-auto">
                {pwLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                {pwLoading ? 'Updating Password...' : 'Update Password'}
              </button>
            </form>
          </div>

          <div className="glass-panel p-6 sm:p-8 space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Administrator Security Policy</h2>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
              Dual-layer QR Challenge + 6-digit Email OTP verification and role-based access control protect this console.
            </div>
            <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
              <li className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Password Hashing</span>
                <span className="font-mono">Argon2id</span>
              </li>
              <li className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">QR Challenge Expiry</span>
                <span className="font-mono">120 seconds</span>
              </li>
              <li className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Email OTP Expiry</span>
                <span className="font-mono">5 minutes</span>
              </li>
              <li className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Session Storage</span>
                <span className="font-mono">HTTP-Only Cookie + CSRF</span>
              </li>
            </ul>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
};
