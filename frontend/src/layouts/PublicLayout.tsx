import React from 'react';
import { Navbar } from '../components/Navbar';

export const PublicLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-gradient-to-br from-apricot-50 via-white to-blue-50 text-slate-900 dark:bg-none dark:bg-navy-950 dark:text-slate-100 cyber-grid">
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-apricot-300/25 blur-3xl dark:bg-apricot-400/10" />
        <div className="absolute -right-24 top-1/4 h-96 w-96 rounded-full bg-electric-400/20 blur-3xl dark:bg-electric-500/15" />
      </div>
      <Navbar />
      <main className="flex-1">{children}</main>
    </div>
  );
};
