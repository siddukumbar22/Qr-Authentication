import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, ShieldCheck, UserPlus } from 'lucide-react';
import { PublicLayout } from '../layouts/PublicLayout';
import { ApiError, authApi } from '../services/api';

export const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    mobile_number: '',
    password: '',
    confirm_password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const passwordChecks = [
    { label: 'At least 8 characters', ok: form.password.length >= 8 },
    { label: 'Uppercase & lowercase letters', ok: /[A-Z]/.test(form.password) && /[a-z]/.test(form.password) },
    { label: 'At least one number', ok: /\d/.test(form.password) },
    { label: 'At least one special character', ok: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(form.password) },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (form.password !== form.confirm_password) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await authApi.register(form);
      setSuccess(res.message);
      setTimeout(() => {
        navigate('/login', { state: { registeredEmail: res.email } });
      }, 1200);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to complete registration.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <PublicLayout>
      <div className="relative mx-auto flex max-w-xl px-4 py-12 sm:px-6">
        {/* Animated ambient light-orange & blue orbs */}
        <div className="pointer-events-none absolute -left-10 top-8 -z-10 h-52 w-52 rounded-full bg-apricot-300/35 blur-3xl animate-float-orb dark:bg-apricot-400/15" />
        <div className="pointer-events-none absolute -right-10 bottom-8 -z-10 h-56 w-56 rounded-full bg-electric-400/30 blur-3xl animate-float-orb-reverse dark:bg-electric-500/20" />

        <div className="glass-panel relative w-full overflow-hidden p-6 sm:p-10 animate-auth-card">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-apricot-400 via-electric-500 to-apricot-300 animate-gradient-flow" />

          <div className="mb-6 flex items-center gap-3 animate-auth-field" style={{ animationDelay: '40ms' }}>
            <div className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-apricot-300/35 to-electric-600/15 border border-apricot-300/70 dark:from-apricot-400/20 dark:to-electric-600/25 dark:border-apricot-300/35">
              <span className="pointer-events-none absolute inset-0 rounded-xl border border-electric-400/40 animate-pulse-ring" />
              <UserPlus className="h-5 w-5 text-electric-600 dark:text-apricot-300" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Create Your Account</h1>
            </div>
          </div>

          {error && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800 animate-shake-alert dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800 animate-qr-reveal dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{success} Redirecting to login...</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="animate-auth-field" style={{ animationDelay: '80ms' }}>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Full Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                className="input-field"
                placeholder="Joe"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              />
            </div>

            <div className="animate-auth-field" style={{ animationDelay: '125ms' }}>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Email Address
              </label>
              <input
                type="email"
                required
                className="input-field"
                placeholder="user@gmail.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>

            <div className="animate-auth-field" style={{ animationDelay: '170ms' }}>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Mobile Number
              </label>
              <input
                type="tel"
                required
                className="input-field"
                placeholder="+91 9876543210"
                value={form.mobile_number}
                onChange={(e) => setForm({ ...form, mobile_number: e.target.value })}
              />
            </div>

            <div className="animate-auth-field" style={{ animationDelay: '215ms' }}>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  className="input-field pr-11"
                  placeholder="Create a strong password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  className="absolute right-3 top-2.5 text-slate-400 transition-colors hover:text-apricot-500 dark:hover:text-apricot-300"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-xs">
                {passwordChecks.map((chk) => (
                  <div
                    key={chk.label}
                    className={`flex items-center gap-1.5 transition-all duration-300 ${
                      chk.ok ? 'translate-x-0.5 text-emerald-600 dark:text-emerald-400 font-medium' : 'text-slate-500'
                    }`}
                  >
                    <ShieldCheck className={`h-3.5 w-3.5 shrink-0 transition-transform duration-300 ${chk.ok ? 'scale-110' : ''}`} />
                    <span>{chk.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="animate-auth-field" style={{ animationDelay: '260ms' }}>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Confirm Password
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                className="input-field"
                placeholder="Re-enter your password"
                value={form.confirm_password}
                onChange={(e) => setForm({ ...form, confirm_password: e.target.value })}
              />
            </div>

            <div className="animate-auth-field pt-1" style={{ animationDelay: '305ms' }}>
              <button type="submit" disabled={loading} className="btn-primary w-full py-3">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {loading ? 'Creating Secure Account...' : 'Create Account'}
              </button>
            </div>
          </form>

          <p className="mt-6 text-center text-sm text-slate-600 animate-auth-field dark:text-slate-400" style={{ animationDelay: '340ms' }}>
            Already have an account?{' '}
            <Link to="/login" className="font-semibold text-electric-600 transition-colors hover:text-apricot-500 dark:text-electric-400 dark:hover:text-apricot-300">
              Sign in here
            </Link>
          </p>
        </div>
      </div>
    </PublicLayout>
  );
};
