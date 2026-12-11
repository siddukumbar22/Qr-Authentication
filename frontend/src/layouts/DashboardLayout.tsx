import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Menu, QrCode, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ThemeToggle } from '../components/ThemeToggle';

export interface SidebarTab {
  id: string;
  label: string;
  icon: React.ReactNode;
}

interface DashboardLayoutProps {
  title: string;
  subtitle: string;
  tabs: SidebarTab[];
  activeTab: string;
  onTabChange: (id: string) => void;
  children: React.ReactNode;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  title,
  subtitle,
  tabs,
  activeTab,
  onTabChange,
  children,
}) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate(user?.role === 'admin' ? '/admin/login' : '/login');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <Link to="/" className="mb-8 flex items-center gap-2.5 px-2 pt-1">
          <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-electric-600 via-blue-500 to-apricot-400 shadow-md shadow-blue-600/25">
            <ShieldCheck className="h-5 w-5 text-white" />
            <QrCode className="absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded bg-white p-0.5 text-apricot-500 dark:bg-navy-950 dark:text-apricot-300" />
          </div>
          <div>
            <span className="text-sm font-bold leading-tight text-slate-900 dark:text-white">
              E-QR &amp; OTP Authentication
            </span>
            <span className="block text-[10px] font-semibold uppercase tracking-widest text-apricot-500 dark:text-apricot-300">
              {user?.role === 'admin' ? 'Admin Console' : 'User Vault'}
            </span>
          </div>
        </Link>

        <nav className="space-y-1.5">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  onTabChange(tab.id);
                  setMobileOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  active
                    ? 'bg-gradient-to-r from-blue-500/15 to-apricot-300/25 text-electric-700 border border-apricot-300/70 shadow-sm dark:from-electric-600/25 dark:to-apricot-400/15 dark:text-white dark:border-apricot-300/40'
                    : 'text-slate-600 hover:bg-apricot-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-navy-800/70 dark:hover:text-slate-100'
                }`}
              >
                <span className={active ? 'text-apricot-500 dark:text-apricot-300' : 'text-slate-500 dark:text-slate-400'}>
                  {tab.icon}
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-apricot-200/70 pt-4 dark:border-blue-800/60">
        <div className="mb-3 rounded-xl border border-apricot-200/80 bg-apricot-50/70 p-3 dark:border-blue-800/70 dark:bg-navy-950/70">
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{user?.full_name}</p>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">{user?.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/10"
        >
          <LogOut className="h-4 w-4" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-gradient-to-br from-apricot-50 via-white to-blue-50 text-slate-900 dark:bg-none dark:bg-navy-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-apricot-200/70 bg-white/90 dark:border-blue-800/60 dark:bg-navy-900/90 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm dark:bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-68 max-w-xs border-r border-apricot-200 bg-white dark:border-blue-800 dark:bg-navy-900">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              aria-label="Close sidebar"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-40 flex items-center justify-between border-b border-apricot-200/70 bg-white/80 px-4 py-4 backdrop-blur-md dark:border-blue-800/60 dark:bg-navy-900/60 sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-300 p-2 text-slate-700 dark:border-slate-800 dark:text-slate-300 lg:hidden"
              aria-label="Open sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold text-slate-900 dark:text-white sm:text-xl">{title}</h1>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400 sm:text-sm">{subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle />
            <Link to="/scanner" className="btn-secondary hidden sm:inline-flex text-xs py-2 px-3.5">
              <QrCode className="h-4 w-4 text-electric-600 dark:text-electric-400" />
              QR Scanner
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 cyber-grid">{children}</main>
      </div>
    </div>
  );
};
