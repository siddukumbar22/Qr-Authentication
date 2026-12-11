import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Clock, KeyRound, Loader2, RefreshCw } from 'lucide-react';
import { PublicLayout } from '../layouts/PublicLayout';
import { OtpInputGroup } from '../components/OtpInputGroup';
import { useAuth } from '../context/AuthContext';
import { useCountdown } from '../hooks/useCountdown';
import { ApiError, authApi } from '../services/api';
import { parseUtcTimestamp } from '../utils/dateTime';

export const OtpVerifyPage: React.FC = () => {
  const navigate = useNavigate();
  const { pendingChallenge, setPendingChallenge, setUser } = useAuth();

  const [otpCode, setOtpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [verifiedDone, setVerifiedDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const computeOtpRemaining = () => {
    if (pendingChallenge?.otpExpiresAt) {
      const diff = Math.floor((parseUtcTimestamp(pendingChallenge.otpExpiresAt).getTime() - Date.now()) / 1000);
      if (!Number.isNaN(diff)) return Math.max(0, diff);
    }
    return pendingChallenge?.otpRemainingSeconds ?? 300;
  };

  const otpTimer = useCountdown(computeOtpRemaining());
  const resendTimer = useCountdown(pendingChallenge?.resendCooldownSeconds ?? 30);

  useEffect(() => {
    if (verifiedDone) return;
    if (pendingChallenge?.challengeId) return;
    try {
      const raw = localStorage.getItem('eqr_otp_pending_challenge');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.challengeId) {
          setPendingChallenge(parsed);
          return;
        }
      }
    } catch {
      // Ignore parse error
    }
    navigate('/login', { replace: true });
  }, [verifiedDone, pendingChallenge, setPendingChallenge, navigate]);

  if (!pendingChallenge && !verifiedDone) return null;

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingChallenge) return;
    if (otpCode.length !== 6) {
      setError('Please enter all 6 digits of your verification code.');
      return;
    }
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      const res = await authApi.verifyOtp({
        challenge_id: pendingChallenge.challengeId,
        otp_code: otpCode,
      });
      setVerifiedDone(true);
      setUser(res.user);
      setPendingChallenge(null);
      setSuccess('OTP verified! Redirecting to your secure dashboard...');
      window.setTimeout(() => {
        navigate(res.user.role === 'admin' ? '/admin/dashboard' : '/dashboard', { replace: true });
      }, 450);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!pendingChallenge || resendTimer.secondsLeft > 0) return;
    setError(null);
    setSuccess(null);
    setResending(true);
    try {
      const res = await authApi.resendOtp(pendingChallenge.challengeId);
      otpTimer.setSecondsLeft(res.otp_remaining_seconds);
      resendTimer.setSecondsLeft(res.resend_cooldown_seconds);
      setOtpCode('');
      setSuccess(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not resend OTP.');
    } finally {
      setResending(false);
    }
  };

  return (
    <PublicLayout>
      <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
        <div className="glass-panel p-6 sm:p-10">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-electric-600/15 to-apricot-300/30 border border-apricot-300/70 dark:from-electric-600/20 dark:to-apricot-400/20 dark:border-apricot-300/30">
              <KeyRound className="h-5 w-5 text-electric-600 dark:text-apricot-300" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Email OTP Verification</h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Step 3 of 3 · Code sent to{' '}
                <span className="font-medium text-slate-900 dark:text-slate-200">{pendingChallenge?.maskedEmail || 'your email'}</span>
              </p>
            </div>
          </div>

          <div className="mb-6 flex items-center justify-between rounded-xl border border-apricot-200/80 bg-apricot-50/70 px-4 py-3 text-xs dark:border-blue-800/70 dark:bg-navy-950/70">
            <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
              <Clock className="h-4 w-4 text-apricot-500 dark:text-apricot-300" />
              OTP Validity Window
            </span>
            <span className={`font-mono font-bold ${otpTimer.isExpired ? 'text-rose-600 dark:text-rose-400' : 'text-electric-600 dark:text-electric-400'}`}>
              {otpTimer.isExpired ? 'EXPIRED' : otpTimer.formatted}
            </span>
          </div>

          {!error && !success && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/80 p-3.5 text-xs text-blue-900 dark:border-blue-500/30 dark:bg-electric-600/10 dark:text-blue-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-electric-600 dark:text-electric-400" />
              <span>
                A 6-digit OTP email has been dispatched to{' '}
                <strong className="text-slate-900 dark:text-white">{pendingChallenge?.maskedEmail || 'your email'}</strong>. Check your
                Inbox (and Spam/Promotions folder if needed).
              </span>
            </div>
          )}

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

          <form onSubmit={handleVerify} className="space-y-6">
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
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {loading ? 'Verifying Code...' : 'Verify OTP & Sign In'}
            </button>
          </form>

          <div className="mt-6 flex items-center justify-between border-t border-apricot-200/70 pt-4 text-xs dark:border-blue-800/60">
            <button
              type="button"
              onClick={handleResend}
              disabled={resending || resendTimer.secondsLeft > 0}
              className="inline-flex items-center gap-1.5 font-semibold text-apricot-500 hover:text-electric-600 disabled:cursor-not-allowed disabled:text-slate-400 dark:text-apricot-300 dark:hover:text-blue-300 dark:disabled:text-slate-500"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
              {resendTimer.secondsLeft > 0
                ? `Resend OTP in ${resendTimer.secondsLeft}s`
                : 'Resend OTP'}
            </button>

            <Link
              to={pendingChallenge?.portal === 'admin' ? '/admin/login' : '/login'}
              onClick={() => setPendingChallenge(null)}
              className="text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              Restart Login
            </Link>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
};
