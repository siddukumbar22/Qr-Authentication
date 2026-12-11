import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, QrCode, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ThemeToggle } from './ThemeToggle';

export const Navbar: React.FC = () => {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const location = useLocation();
  const isHome = location.pathname === '/';

  const navItems = [
    { label: 'Home', href: isHome ? '#home' : '/' },
    { label: 'About', href: isHome ? '#about' : '/#about' },
    { label: 'Features', href: isHome ? '#features' : '/#features' },
    { label: 'How It Works', href: isHome ? '#how-it-works' : '/#how-it-works' },
    { label: 'Contact', href: isHome ? '#contact' : '/#contact' },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-apricot-200/80 bg-white/85 backdrop-blur-xl dark:border-blue-800/60 dark:bg-navy-950/85">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
        <Link to="/" className="flex items-center gap-2.5 group">
          <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-electric-600 via-blue-500 to-apricot-400 shadow-lg shadow-blue-600/25 transition-transform duration-200 group-hover:scale-105">
            <ShieldCheck className="h-5 w-5 text-white" />
            <QrCode className="absolute -bottom-1 -right-1 h-4 w-4 rounded bg-white p-0.5 text-apricot-500 border border-apricot-300/60 dark:bg-navy-950 dark:text-apricot-300" />
          </div>
          <div>
            <span className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
              E-QR &amp; OTP Authentication
            </span>
            <span className="block text-[10px] font-semibold uppercase tracking-widest bg-gradient-to-r from-electric-600 to-apricot-500 bg-clip-text text-transparent dark:from-electric-400 dark:to-apricot-300">
              Dual-Layer Security
            </span>
          </div>
        </Link>

        <nav className="hidden items-center gap-7 md:flex">
          {navItems.map((item) =>
            item.href.startsWith('#') ? (
              <a
                key={item.label}
                href={item.href}
                className="text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              >
                {item.label}
              </a>
            ) : (
              <Link
                key={item.label}
                to={item.href}
                className="text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              >
                {item.label}
              </Link>
            ),
          )}
          <Link
            to="/scanner"
            className="text-sm font-semibold text-apricot-500 transition-colors hover:text-electric-600 dark:text-apricot-300 dark:hover:text-electric-300"
          >
            QR Scanner
          </Link>
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <ThemeToggle />
          {user ? (
            <Link
              to={user.role === 'admin' ? '/admin/dashboard' : '/dashboard'}
              className="btn-primary"
            >
              Go to Dashboard
            </Link>
          ) : (
            <>
              <Link to="/login" className="btn-secondary">
                Login
              </Link>
              <Link to="/register" className="btn-primary">
                Register
              </Link>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 md:hidden">
          <ThemeToggle />
          <button
            type="button"
            className="rounded-lg border border-slate-300 p-2 text-slate-700 dark:border-slate-800 dark:text-slate-300"
            onClick={() => setOpen((p) => !p)}
            aria-label="Toggle navigation menu"
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-apricot-200/80 bg-white px-4 py-4 dark:border-blue-800/60 dark:bg-navy-900 md:hidden">
          <div className="flex flex-col gap-3">
            {navItems.map((item) => (
              <a
                key={item.label}
                href={item.href}
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-apricot-50 dark:text-slate-200 dark:hover:bg-navy-800"
              >
                {item.label}
              </a>
            ))}
            <Link
              to="/scanner"
              onClick={() => setOpen(false)}
              className="rounded-lg px-3 py-2 text-sm font-semibold text-apricot-500 hover:bg-apricot-50 dark:text-apricot-300 dark:hover:bg-navy-800"
            >
              QR Scanner
            </Link>
            <div className="mt-2 flex flex-col gap-2 border-t border-apricot-200/70 pt-3 dark:border-blue-800/60">
              {user ? (
                <Link
                  to={user.role === 'admin' ? '/admin/dashboard' : '/dashboard'}
                  onClick={() => setOpen(false)}
                  className="btn-primary w-full"
                >
                  Dashboard
                </Link>
              ) : (
                <>
                  <Link to="/login" onClick={() => setOpen(false)} className="btn-secondary w-full">
                    Login
                  </Link>
                  <Link to="/register" onClick={() => setOpen(false)} className="btn-primary w-full">
                    Register
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
