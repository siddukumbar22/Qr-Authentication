import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

interface ThemeToggleProps {
  className?: string;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ className = '' }) => {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={!isDark}
      className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-300/90 bg-white/85 text-slate-700 shadow-sm transition-all duration-200 hover:border-electric-500/60 hover:bg-slate-100 hover:text-electric-600 focus:outline-none focus:ring-2 focus:ring-electric-500/40 dark:border-slate-700/80 dark:bg-navy-800/85 dark:text-slate-200 dark:hover:border-electric-400/60 dark:hover:bg-navy-700/85 dark:hover:text-electric-400 ${className}`}
    >
      <Sun
        className={`h-4 w-4 transition-all duration-300 ${
          isDark ? 'rotate-90 scale-0 opacity-0 absolute' : 'rotate-0 scale-100 opacity-100 text-amber-500'
        }`}
      />
      <Moon
        className={`h-4 w-4 transition-all duration-300 ${
          isDark ? 'rotate-0 scale-100 opacity-100 text-electric-400' : '-rotate-90 scale-0 opacity-0 absolute'
        }`}
      />
    </button>
  );
};
