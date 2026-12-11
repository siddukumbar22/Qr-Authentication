import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { PublicLayout } from '../layouts/PublicLayout';
import { OtpInputGroup } from '../components/OtpInputGroup';
import { useCountdown } from '../hooks/useCountdown';
import { ApiError, authApi } from '../services/api';

type ResetStep = 'email' | 'otp' | 'new-password';

export const ForgotPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const navState = (location.state as { email?: string; portal?: 'user' | 'admin' } | null) || {};
  const portal: 'user' | 'admin' = navState.portal === 'admin' ? 'admin' : 'user';
  const loginPath = portal === 'admin' ? '/admin/login' : '/login';

  const [step, setStep] = useState<ResetStep>('email');
  const [email, setEmail] = useState(navState.email || '');
  const [resetId, setResetId] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [resetToken, setResetToken] = useState('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const otpTimer = useCountdown(0);
  const resendTimer = useCountdown(0);

  const passwordChecks = [
    { label: 'At least 8 characters', ok: newPassword.length >= 8 },
    { label: 'Uppercase & lowercase letters', ok: /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) },
    { label: 'At least one number', ok: /\d/.test(newPassword) },
    { label: 'At least one special character', ok: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(newPassword) },
  ];

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await authApi.forgotPassword({ email: email.trim(), portal });
      setResetId(res.reset_id);
      setMaskedEmail(res.masked_email);
      setOtpCode('');
      otpTimer.setSecondsLeft(res.otp_expires_in_seconds);
      resendTimer.setSecondsLeft(res.resend_cooldown_seconds);
      setSuccess(res.message);
      setStep('otp');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to send password reset OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!resetId || resendTimer.secondsLeft > 0) return;
    setError(null);
    setSuccess(null);
    setResending(true);
    try {
      const res = await authApi.resendForgotPasswordOtp(resetId);
      setOtpCode('');
      otpTimer.setSecondsLeft(res.otp_expires_in_seconds);
      resendTimer.setSecondsLeft(res.resend_cooldown_seconds);
      setSuccess(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not resend password reset OTP.');
    } finally {
      setResending(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpCode.length !== 6) {
      setError('Please enter all 6 digits of your verification code.');
      return;
    }
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await authApi.verifyForgotPasswordOtp({ reset_id: resetId, otp_code: otpCode });
      setResetToken(res.reset_token);
      setSuccess(res.message);
      setStep('new-password');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await authApi.resetForgotPassword({
        reset_id: resetId,
        reset_token: resetToken,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setSuccess(res.message);
      window.setTimeout(() => {
        navigate(loginPath, {
          replace: true,
          state: { registeredEmail: email.trim(), passwordResetSuccess: true },
        });
      }, 900);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <PublicLayout>
      <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
        <div className="glass-panel p-6 sm:p-10">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-electric-600/15 to-apricot-300/30 border border-apricot-300/70 dark:from-electric-600/20 dark:to-apricot-400/20 dark:border-apricot-300/30">
              {step === 'email' ? (
                <Mail className="h-5 w-5 text-electric-600 dark:text-apricot-300" />
              ) : step === 'otp' ? (
                <KeyRound className="h-5 w-5 text-apricot-500 dark:text-apricot-300" />
              ) : (
                <Lock className="h-5 w-5 text-electric-600 dark:text-electric-400" />
              )}
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Reset Your Password</h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {step === 'email' && 'Step 1 of 3 · Enter your registered email address'}
                {step === 'otp' && `Step 2 of 3 · Enter the 6-digit OTP sent to ${maskedEmail || 'your email'}`}
                {step === 'new-password' && 'Step 3 of 3 · Create a new strong password'}
              </p>
            </div>
          </div>

          {error && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{success}</span>
            </div>
          )}

          {step === 'email' && (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Registered Email Address
                </label>
                <input
                  type="email"
                  required
                  className="input-field"
                  placeholder={portal === 'admin' ? 'admin@example.edu' : 'you@example.edu'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <button type="submit" disabled={loading} className="btn-primary w-full py-3 mt-2">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                {loading ? 'Sending OTP...' : 'Send Reset OTP to Email'}
              </button>
            </form>
          )}

          {step === 'otp' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between rounded-xl border border-apricot-200/80 bg-apricot-50/70 px-4 py-3 text-xs dark:border-blue-800/70 dark:bg-navy-950/70">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <Clock className="h-4 w-4 text-apricot-500 dark:text-apricot-300" />
                  OTP Validity Window
                </span>
                <span className={`font-mono font-bold ${otpTimer.isExpired ? 'text-rose-600 dark:text-rose-400' : 'text-electric-600 dark:text-electric-400'}`}>
                  {otpTimer.isExpired ? 'EXPIRED' : otpTimer.formatted}
                </span>
              </div>

              <form onSubmit={handleVerifyOtp} className="space-y-6">
                <div>
                  <label className="mb-3 block text-center text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Enter 6-Digit Verification Code
                  </label>
                  <OtpInputGroup value={otpCode} onChange={setOtpCode} disabled={loading} />
                </div>

                <button
                  type="submit"
                  disabled={loading || otpCode.length !== 6 || otpTimer.isExpired}
                  className="btn-primary w-full py-3"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                  {loading ? 'Verifying OTP...' : 'Verify OTP & Continue'}
                </button>
              </form>

              <div className="flex items-center justify-between border-t border-apricot-200/70 pt-4 text-xs dark:border-blue-800/60">
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={resending || resendTimer.secondsLeft > 0}
                  className="inline-flex items-center gap-1.5 font-semibold text-apricot-500 hover:text-electric-600 disabled:cursor-not-allowed disabled:text-slate-400 dark:text-apricot-300 dark:hover:text-blue-300 dark:disabled:text-slate-500"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
                  {resendTimer.secondsLeft > 0
                    ? `Resend OTP in ${resendTimer.secondsLeft}s`
                    : 'Resend OTP'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSuccess(null);
                    setStep('email');
                  }}
                  className="text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                >
                  Change Email
                </button>
              </div>
            </div>
          )}

          {step === 'new-password' && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    New Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-electric-600 hover:text-electric-500 dark:text-electric-400 dark:hover:text-blue-300"
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  className="input-field"
                  placeholder="Create a strong new password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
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
                  type={showPassword ? 'text' : 'password'}
                  required
                  className="input-field"
                  placeholder="Re-enter your new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>

              <button type="submit" disabled={loading} className="btn-primary w-full py-3 mt-2">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                {loading ? 'Resetting Password...' : 'Save New Password'}
              </button>
            </form>
          )}

          <div className="mt-6 border-t border-slate-200 pt-4 text-center text-xs dark:border-slate-800">
            <Link
              to={loginPath}
              className="inline-flex items-center gap-1.5 font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to {portal === 'admin' ? 'Administrator Login' : 'Sign In'}
            </Link>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
};
