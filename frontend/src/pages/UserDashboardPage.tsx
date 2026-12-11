import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  History,
  LayoutDashboard,
  Lock,
  MonitorSmartphone,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { DashboardLayout, SidebarTab } from '../layouts/DashboardLayout';
import { StatusBadge } from '../components/StatusBadge';
import { formatIndiaDate, formatIndiaDateTime } from '../utils/dateTime';
import {
  ApiError,
  DeviceSessionItem,
  LoginHistoryItem,
  userApi,
  UserProfileResponse,
} from '../services/api';

const USER_TABS: SidebarTab[] = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: 'profile', label: 'My Profile', icon: <UserIcon className="h-4 w-4" /> },
  { id: 'security', label: 'Security Settings', icon: <Lock className="h-4 w-4" /> },
  { id: 'history', label: 'Login History', icon: <History className="h-4 w-4" /> },
  { id: 'devices', label: 'Devices', icon: <MonitorSmartphone className="h-4 w-4" /> },
];

export const UserDashboardPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState('overview');
  const [profile, setProfile] = useState<UserProfileResponse | null>(null);
  const [history, setHistory] = useState<LoginHistoryItem[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyFilter, setHistoryFilter] = useState('');
  const [devices, setDevices] = useState<DeviceSessionItem[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [editForm, setEditForm] = useState({ full_name: '', mobile_number: '' });
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '', confirm_password: '' });

  const loadOverview = useCallback(async () => {
    try {
      const p = await userApi.profile();
      setProfile(p);
      setEditForm({ full_name: p.full_name, mobile_number: p.mobile_number });
    } catch {
      // Handled by auth context
    }
  }, []);

  const loadHistory = useCallback(async (page = historyPage, statusFilter = historyFilter) => {
    try {
      const res = await userApi.loginHistory({ page, page_size: 8, status_filter: statusFilter || undefined });
      setHistory(res.items);
      setHistoryTotal(res.total);
    } catch {
      // Ignore
    }
  }, [historyPage, historyFilter]);

  const loadDevices = useCallback(async () => {
    try {
      const res = await userApi.devices();
      setDevices(res.sessions);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    loadOverview();
    loadHistory(1, '');
    loadDevices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const updated = await userApi.updateProfile(editForm);
      setProfile(updated);
      setFeedback({ type: 'success', text: 'Profile information updated successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof ApiError ? err.message : 'Failed to update profile.' });
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await userApi.changePassword(pwForm);
      setPwForm({ current_password: '', new_password: '', confirm_password: '' });
      setFeedback({ type: 'success', text: res.message });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof ApiError ? err.message : 'Failed to update password.' });
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setFeedback(null);
    try {
      await userApi.revokeDevice(sessionId);
      await loadDevices();
      await loadOverview();
      setFeedback({ type: 'success', text: 'Device session revoked.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof ApiError ? err.message : 'Could not revoke session.' });
    }
  };

  const failedNotifications = history.filter((h) => h.status === 'failure').slice(0, 3);

  return (
    <DashboardLayout
      title={profile ? `Welcome back, ${profile.full_name}` : 'User Security Dashboard'}
      subtitle="Manage your dual-factor QR + OTP authenticated identity and session security"
      tabs={USER_TABS}
      activeTab={activeTab}
      onTabChange={(t) => {
        setFeedback(null);
        setActiveTab(t);
      }}
    >
      {feedback && (
        <div
          className={`mb-6 flex items-center gap-2.5 rounded-xl border p-4 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {activeTab === 'overview' && profile && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="glass-panel p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Account Status</p>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-2xl font-bold text-slate-900 dark:text-white">{profile.is_active ? 'Active' : 'Suspended'}</span>
                <StatusBadge status={profile.is_active ? 'active' : 'inactive'} />
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Email Verified: {profile.email_verified ? 'Yes' : 'Pending'}
              </p>
            </div>

            <div className="glass-panel p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Last Successful Login</p>
              <p className="mt-3 text-lg font-bold text-slate-900 dark:text-white">
                {profile.last_successful_login
                  ? formatIndiaDateTime(profile.last_successful_login)
                  : 'Current Session'}
              </p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{profile.active_sessions_count} active session(s)</p>
            </div>

            <div className="glass-panel p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Login Attempts</p>
              <p className="mt-3 text-2xl font-bold text-slate-900 dark:text-white">{profile.total_login_attempts}</p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                {profile.successful_logins} successful · {profile.failed_login_attempts} failed
              </p>
            </div>

            <div className="glass-panel p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Security Status</p>
              <div className="mt-3 flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="h-6 w-6" />
                <span className="text-lg font-bold text-slate-900 dark:text-white">QR + OTP Enforced</span>
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Argon2id + HTTP-Only Session</p>
            </div>
          </div>

          {failedNotifications.length > 0 && (
            <div className="glass-panel border-amber-300 dark:border-amber-500/30 p-5">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-5 w-5" />
                <h2 className="text-sm font-semibold">Recent Failed Authentication Notifications</h2>
              </div>
              <div className="mt-3 space-y-2">
                {failedNotifications.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-navy-950/70"
                  >
                    <span className="text-slate-700 dark:text-slate-200">
                      <strong>{item.event_type}</strong> — {item.failure_reason || 'Verification failed'}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {item.ip_address} · {formatIndiaDateTime(item.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="glass-panel p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">Profile Summary</h2>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                  <dt className="text-slate-500 dark:text-slate-400">Full Name</dt>
                  <dd className="font-medium text-slate-900 dark:text-white">{profile.full_name}</dd>
                </div>
                <div className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                  <dt className="text-slate-500 dark:text-slate-400">Email</dt>
                  <dd className="font-medium text-slate-900 dark:text-white">{profile.email}</dd>
                </div>
                <div className="flex justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                  <dt className="text-slate-500 dark:text-slate-400">Mobile Number</dt>
                  <dd className="font-medium text-slate-900 dark:text-white">{profile.mobile_number}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Member Since</dt>
                  <dd className="font-medium text-slate-900 dark:text-white">{formatIndiaDate(profile.created_at)}</dd>
                </div>
              </dl>
            </div>

            <div className="glass-panel p-6">
                <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Recent Authentication Activity</h2>
                <Activity className="h-4 w-4 text-apricot-500 dark:text-apricot-300" />
              </div>
              <div className="mt-4 space-y-2.5">
                {history.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs dark:border-slate-800/80 dark:bg-navy-950/60"
                  >
                    <div>
                      <p className="font-semibold text-slate-800 dark:text-slate-200">{item.event_type}</p>
                      <p className="text-slate-500 dark:text-slate-400">{formatIndiaDateTime(item.created_at)}</p>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'profile' && profile && (
        <div className="glass-panel max-w-xl p-6 sm:p-8">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">My Profile</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Update your personal contact details.</p>
          <form onSubmit={handleProfileSave} className="mt-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Full Name
              </label>
              <input
                type="text"
                required
                className="input-field"
                value={editForm.full_name}
                onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Email Address (Verified Identity)
              </label>
              <input type="email" disabled className="input-field opacity-60 cursor-not-allowed" value={profile.email} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Mobile Number
              </label>
              <input
                type="tel"
                required
                className="input-field"
                value={editForm.mobile_number}
                onChange={(e) => setEditForm({ ...editForm, mobile_number: e.target.value })}
              />
            </div>
            <button type="submit" className="btn-primary">
              Save Profile Changes
            </button>
          </form>
        </div>
      )}

      {activeTab === 'security' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="glass-panel p-6 sm:p-8">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Change Account Password</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Passwords are hashed with Argon2id before storage.</p>
            <form onSubmit={handlePasswordChange} className="mt-6 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  className="input-field"
                  value={pwForm.current_password}
                  onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  New Password
                </label>
                <input
                  type="password"
                  required
                  className="input-field"
                  value={pwForm.new_password}
                  onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  className="input-field"
                  value={pwForm.confirm_password}
                  onChange={(e) => setPwForm({ ...pwForm, confirm_password: e.target.value })}
                />
              </div>
              <button type="submit" className="btn-primary">
                Update Password
              </button>
            </form>
          </div>

          <div className="glass-panel p-6 sm:p-8 space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Multi-Factor Policy</h2>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
              Dual-layer QR Challenge + 6-digit Email OTP verification is mandatory for every sign-in on this account.
            </div>
            <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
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

      {activeTab === 'history' && (
        <div className="glass-panel p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Authentication History</h2>
            <select
              className="input-field w-auto"
              value={historyFilter}
              onChange={(e) => {
                setHistoryFilter(e.target.value);
                setHistoryPage(1);
                loadHistory(1, e.target.value);
              }}
            >
              <option value="">All Events</option>
              <option value="success">Success Only</option>
              <option value="failure">Failures Only</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-3 pr-4">Event</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">IP Address</th>
                  <th className="py-3 pr-4">Details</th>
                  <th className="py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/70">
                {history.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 pr-4 font-medium text-slate-900 dark:text-white">{item.event_type}</td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-slate-600 dark:text-slate-300">{item.ip_address || '-'}</td>
                    <td className="py-3 pr-4 text-xs text-slate-500 dark:text-slate-400">{item.failure_reason || 'Verified'}</td>
                    <td className="py-3 text-xs text-slate-500 dark:text-slate-400">{formatIndiaDateTime(item.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total events: {historyTotal}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={historyPage <= 1}
                onClick={() => {
                  const p = historyPage - 1;
                  setHistoryPage(p);
                  loadHistory(p, historyFilter);
                }}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={historyPage * 8 >= historyTotal}
                onClick={() => {
                  const p = historyPage + 1;
                  setHistoryPage(p);
                  loadHistory(p, historyFilter);
                }}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'devices' && (
        <div className="glass-panel p-6">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Authenticated Sessions &amp; Devices</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Review active HTTP-only sessions and revoke unrecognized devices.</p>
          <div className="mt-5 space-y-3">
            {devices.map((dev) => (
              <div
                key={dev.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-navy-950/70"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">{dev.ip_address || 'Unknown IP'}</span>
                    {dev.is_current && (
                      <span className="rounded-full bg-gradient-to-r from-electric-600/15 to-apricot-300/30 px-2 py-0.5 text-[11px] font-semibold text-electric-700 border border-apricot-300/60 dark:from-electric-600/20 dark:to-apricot-400/20 dark:text-apricot-200 dark:border-apricot-300/30">
                        Current Session
                      </span>
                    )}
                    <StatusBadge status={dev.is_active ? 'active' : 'revoked'} />
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">{dev.user_agent}</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Started: {formatIndiaDateTime(dev.created_at)} · Expires:{' '}
                    {formatIndiaDateTime(dev.expires_at)}
                  </p>
                </div>
                {dev.is_active && !dev.is_current && (
                  <button
                    type="button"
                    onClick={() => handleRevokeSession(dev.id)}
                    className="btn-secondary border-rose-300 text-rose-600 dark:border-rose-500/40 dark:text-rose-300 text-xs py-1.5 px-3"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </DashboardLayout>
  );
};
