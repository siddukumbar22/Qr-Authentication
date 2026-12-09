import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { PublicLayout } from '../layouts/PublicLayout';
import { ApiError, authApi, QRGenerateResponse } from '../services/api';
import { useCountdown } from '../hooks/useCountdown';
import { useAuth } from '../context/AuthContext';

interface LoginPageProps {
  portal?: 'user' | 'admin';
}

export const LoginPage: React.FC<LoginPageProps> = ({ portal = 'user' }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { setPendingChallenge } = useAuth();

  const navState = (location.state as { registeredEmail?: string; passwordResetSuccess?: boolean } | null) || null;
  const prefilledEmail = navState?.registeredEmail || '';
  const passwordResetSuccess = Boolean(navState?.passwordResetSuccess);
  const [email, setEmail] = useState(prefilledEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [step, setStep] = useState<'credentials' | 'qr'>('credentials');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [maskedEmail, setMaskedEmail] = useState('');
  const [qrData, setQrData] = useState<QRGenerateResponse | null>(null);
  const [qrStatus, setQrStatus] = useState<string>('pending');

  const { secondsLeft, setSecondsLeft, formatted, isExpired } = useCountdown(0);

  const checkChallengeAndAdvance = React.useCallback(
    async (challengeId: string, fallbackEmail: string) => {
      try {
        const statusRes = await authApi.qrStatus(challengeId);
        setQrStatus(statusRes.status);
        setSecondsLeft(statusRes.remaining_seconds);

        if (statusRes.otp_required) {
          setPendingChallenge({
            challengeId: statusRes.challenge_id,
            maskedEmail: statusRes.masked_email || fallbackEmail,
            portal,
            otpExpiresAt: statusRes.otp_expires_at,
            otpRemainingSeconds: statusRes.otp_remaining_seconds,
            resendCooldownSeconds: statusRes.resend_cooldown_seconds,
          });
          localStorage.removeItem('aegisqr_active_qr');
          navigate('/verify-otp');
          return true;
        }
      } catch {
        // Ignore transient polling errors
      }
      return false;
    },
    [navigate, portal, setPendingChallenge, setSecondsLeft],
  );

  // Restore active QR challenge if user refreshed or returned from /scanner in same browser
  useEffect(() => {
    try {
      const raw = localStorage.getItem('aegisqr_active_qr');
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        qrData: QRGenerateResponse;
        maskedEmail: string;
        portal: 'user' | 'admin';
      };
      if (saved.portal !== portal || !saved.qrData?.challenge_id) return;

      authApi
        .qrStatus(saved.qrData.challenge_id)
        .then((statusRes) => {
          if (statusRes.otp_required) {
            setPendingChallenge({
              challengeId: statusRes.challenge_id,
              maskedEmail: statusRes.masked_email || saved.maskedEmail,
              portal,
              otpExpiresAt: statusRes.otp_expires_at,
              otpRemainingSeconds: statusRes.otp_remaining_seconds,
              resendCooldownSeconds: statusRes.resend_cooldown_seconds,
            });
            localStorage.removeItem('aegisqr_active_qr');
            navigate('/verify-otp');
          } else if (statusRes.status === 'pending' && statusRes.remaining_seconds > 0) {
            setMaskedEmail(saved.maskedEmail);
            setQrData(saved.qrData);
            setQrStatus(statusRes.status);
            setSecondsLeft(statusRes.remaining_seconds);
            setStep('qr');
          } else {
            localStorage.removeItem('aegisqr_active_qr');
          }
        })
        .catch(() => {
          localStorage.removeItem('aegisqr_active_qr');
        });
    } catch {
      localStorage.removeItem('aegisqr_active_qr');
    }
  }, [navigate, portal, setPendingChallenge, setSecondsLeft]);

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const loginRes = await authApi.login({ email, password, portal });
      setMaskedEmail(loginRes.masked_email);
      const qr = await authApi.generateQr();
      setQrData(qr);
      setQrStatus(qr.status);
      setSecondsLeft(qr.expires_in_seconds);
      setStep('qr');
      try {
        localStorage.setItem(
          'aegisqr_active_qr',
          JSON.stringify({ qrData: qr, maskedEmail: loginRes.masked_email, portal }),
        );
      } catch {
        // Ignore storage errors
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegenerateQr = async () => {
    setError(null);
    setLoading(true);
    try {
      const qr = await authApi.generateQr();
      setQrData(qr);
      setQrStatus(qr.status);
      setSecondsLeft(qr.expires_in_seconds);
      try {
        localStorage.setItem('aegisqr_active_qr', JSON.stringify({ qrData: qr, maskedEmail, portal }));
      } catch {
        // Ignore storage errors
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to regenerate QR challenge.');
    } finally {
      setLoading(false);
    }
  };

  // Poll QR status every 2s AND react immediately on tab focus / BroadcastChannel
  useEffect(() => {
    if (step !== 'qr' || !qrData?.challenge_id) return;
    if (qrStatus !== 'pending') return;

    const cid = qrData.challenge_id;
    const interval = window.setInterval(() => {
      void checkChallengeAndAdvance(cid, maskedEmail);
    }, 2000);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkChallengeAndAdvance(cid, maskedEmail);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('aegisqr_auth');
      bc.onmessage = (ev) => {
        if (ev.data?.type === 'QR_CONFIRMED') {
          void checkChallengeAndAdvance(cid, maskedEmail);
        }
      };
    }

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      bc?.close();
    };
  }, [step, qrData?.challenge_id, qrStatus, maskedEmail, checkChallengeAndAdvance]);

  const handleDownloadQr = () => {
    if (!qrData?.qr_image_base64) return;
    const link = document.createElement('a');
    link.href = qrData.qr_image_base64;
    link.download = `aegisqr-challenge-${qrData.challenge_id.slice(0, 8)}.png`;
    link.click();
  };

  const isAdmin = portal === 'admin';

  return (
    <PublicLayout>
      <div className="mx-auto max-w-xl px-4 py-12 sm:px-6">
        <div className="glass-panel p-6 sm:p-10">
          <div className="mb-6 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-electric-600/10 border border-electric-500/25 dark:bg-electric-600/20 dark:border-electric-500/30">
                {isAdmin ? (
                  <ShieldCheck className="h-5 w-5 text-electric-600 dark:text-electric-400" />
                ) : (
                  <Lock className="h-5 w-5 text-electric-600 dark:text-electric-400" />
                )}
              </div>
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                  {isAdmin ? 'Administrator Sign In' : 'Sign In to AegisQR'}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {step === 'credentials'
                    ? 'Step 1 of 3 · Verify account credentials'
                    : 'Step 2 of 3 · Scan QR challenge with an authorised device'}
                </p>
              </div>
            </div>
          </div>

          {prefilledEmail && step === 'credentials' && (
            <div className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>
                {passwordResetSuccess
                  ? 'Password reset successfully! Please sign in with your new password.'
                  : 'Registration complete! Please enter your password to initiate QR authentication.'}
              </span>
            </div>
          )}

          {error && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {step === 'credentials' ? (
            <form onSubmit={handleCredentialsSubmit} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Registered Email Address
                </label>
                <input
                  type="email"
                  required
                  className="input-field"
                  placeholder={isAdmin ? 'admin@example.edu' : 'you@example.edu'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Password
                  </label>
                  <Link
                    to="/forgot-password"
                    state={{ email, portal }}
                    className="text-xs font-semibold text-electric-600 transition-colors hover:text-electric-500 dark:text-electric-400 dark:hover:text-blue-300"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    className="input-field pr-11"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute right-3 top-2.5 text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button type="submit" disabled={loading} className="btn-primary w-full py-3 mt-2">
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
                {loading ? 'Verifying & Generating QR...' : 'Login & Generate QR Challenge'}
              </button>

              <div className="mt-6 flex items-center justify-between border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                {isAdmin ? (
                  <Link to="/login" className="transition-colors hover:text-slate-900 dark:hover:text-white">
                    &larr; Standard User Login
                  </Link>
                ) : (
                  <>
                    <span>
                      New here?{' '}
                      <Link to="/register" className="font-semibold text-electric-600 hover:text-electric-500 dark:text-electric-400 dark:hover:text-blue-300">
                        Create account
                      </Link>
                    </span>
                    <Link to="/admin/login" className="transition-colors hover:text-slate-900 dark:hover:text-white">
                      Admin Portal &rarr;
                    </Link>
                  </>
                )}
              </div>
            </form>
          ) : (
            <div className="space-y-6">
              <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-6 text-center dark:border-slate-800 dark:bg-navy-950/70">
                <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-electric-500/30 bg-electric-600/10 px-3 py-1 text-xs font-semibold text-electric-700 dark:bg-electric-600/15 dark:text-blue-300">
                  <Clock className="h-3.5 w-3.5" />
                  <span>{isExpired || qrStatus === 'expired' ? 'Challenge Expired' : `Expires in ${formatted}`}</span>
                </div>

                {qrData?.qr_image_base64 && (
                  <div className="mx-auto my-3 inline-block rounded-2xl border border-slate-200 bg-white p-3 shadow-lg dark:border-transparent">
                    <img
                      src={qrData.qr_image_base64}
                      alt="Authentication QR Challenge"
                      className={`h-52 w-52 object-contain transition-opacity ${
                        isExpired || qrStatus === 'expired' ? 'opacity-25 grayscale' : ''
                      }`}
                    />
                  </div>
                )}

                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Challenge ID: <span className="font-mono text-slate-700 dark:text-slate-300">{qrData?.challenge_id.slice(0, 12)}...</span>
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <Link
                    to="/scanner"
                    target="_blank"
                    rel="noreferrer"
                    className="btn-primary text-xs py-2 px-4"
                  >
                    <Smartphone className="h-4 w-4" />
                    Open Authorised Scanner
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>

                  <button type="button" onClick={handleDownloadQr} className="btn-secondary text-xs py-2 px-3.5">
                    <Download className="h-4 w-4" />
                    Download QR PNG
                  </button>

                  <button
                    type="button"
                    onClick={handleRegenerateQr}
                    disabled={loading}
                    className="btn-secondary text-xs py-2 px-3.5"
                  >
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                    Refresh QR
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs leading-relaxed text-slate-600 dark:border-slate-800/80 dark:bg-navy-900/60 dark:text-slate-300">
                <p className="font-semibold text-slate-900 dark:text-white">Cross-Device Instructions:</p>
                <p className="mt-1 text-slate-600 dark:text-slate-400">
                  Open <span className="font-mono text-electric-600 dark:text-electric-400">/scanner</span> on your phone or in a second browser
                  window, scan this QR code (or upload the downloaded QR PNG), and confirm. Once verified, this page
                  automatically advances to email OTP verification for <span className="font-medium text-slate-900 dark:text-slate-200">{maskedEmail}</span>.
                </p>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-electric-600 dark:text-electric-400" />
                  Waiting for QR confirmation ({secondsLeft}s remaining)...
                </span>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem('aegisqr_active_qr');
                    setStep('credentials');
                    setQrData(null);
                  }}
                  className="text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                >
                  Cancel Login
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </PublicLayout>
  );
};
