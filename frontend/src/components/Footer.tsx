import React from 'react';
import { Link } from 'react-router-dom';
import { Mail, QrCode, ShieldCheck } from 'lucide-react';

export const Footer: React.FC = () => {
  return (
    <footer id="contact" className="border-t border-slate-200/80 bg-white/90 py-12 dark:border-slate-800/80 dark:bg-navy-950">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <div className="flex items-center gap-2.5">
              <div className="relative flex h-9 w-9 items-center justify-center rounded-lg bg-electric-600">
                <ShieldCheck className="h-5 w-5 text-white" />
                <QrCode className="absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded bg-white p-0.5 text-electric-600 dark:bg-navy-950 dark:text-electric-400" />
              </div>
              <span className="text-lg font-bold text-slate-900 dark:text-white">AegisQR E-Authentication</span>
            </div>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Dual-layer identity verification platform combining cryptographically random single-use QR challenges and
              time-bound email OTP codes to eliminate credential replay and unauthorized logins.
            </p>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">Platform</h3>
            <ul className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li>
                <a href="/#about" className="transition-colors hover:text-slate-900 dark:hover:text-white">
                  About Project
                </a>
              </li>
              <li>
                <a href="/#features" className="transition-colors hover:text-slate-900 dark:hover:text-white">
                  Features
                </a>
              </li>
              <li>
                <Link to="/scanner" className="transition-colors hover:text-slate-900 dark:hover:text-white">
                  Device QR Scanner
                </Link>
              </li>
              <li>
                <Link to="/admin/login" className="transition-colors hover:text-slate-900 dark:hover:text-white">
                  Administrator Portal
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">Contact</h3>
            <div className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <p className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-electric-600 dark:text-electric-400" />
                <span>security-support@aegisqr.local</span>
              </p>
              <p className="text-xs text-slate-500">Academic Mini-Project · Cybersecurity &amp; Full-Stack Auth</p>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-4 border-t border-slate-200/80 pt-6 text-xs text-slate-500 dark:border-slate-800/80 sm:flex-row">
          <p>&copy; {new Date().getFullYear()} AegisQR E-Authentication System. All rights reserved.</p>
          <p>Protected with Argon2id, HMAC-SHA256 Verifiers &amp; HTTP-Only Sessions</p>
        </div>
      </div>
    </footer>
  );
};
