import React from 'react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';

export const PublicLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-navy-950 dark:text-slate-100 cyber-grid">
      <Navbar />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  );
};
