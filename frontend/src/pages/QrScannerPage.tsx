import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Loader2,
  QrCode,
  RotateCcw,
  ShieldAlert,
  Upload,
  XCircle,
} from 'lucide-react';
import { PublicLayout } from '../layouts/PublicLayout';
import { useAuth } from '../context/AuthContext';
import { ApiError, authApi, QRConfirmResponse } from '../services/api';

type ScanState = 'idle' | 'scanning' | 'verifying' | 'success' | 'invalid' | 'expired' | 'reused' | 'error';

export const QrScannerPage: React.FC = () => {
  const navigate = useNavigate();
  const { setPendingChallenge } = useAuth();
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const processingRef = useRef(false);

  const [scanState, setScanState] = useState<ScanState>('idle');
  const [message, setMessage] = useState<string>('Grant camera permission to scan an active authentication QR code.');
  const [confirmInfo, setConfirmInfo] = useState<QRConfirmResponse | null>(null);
  const [hasSameBrowserTx, setHasSameBrowserTx] = useState(false);

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // Ignore cleanup errors
      }
      scannerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const submitScannedPayload = async (decodedText: string) => {
    if (processingRef.current) return;
    processingRef.current = true;
    setScanState('verifying');
    setMessage('Validating QR challenge with security server...');
    await stopCamera();

    try {
      const res = await authApi.confirmQr(decodedText.trim());
      setConfirmInfo(res);
      setScanState('success');
      setMessage(res.message);

      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('eqr_otp_auth');
        bc.postMessage({ type: 'QR_CONFIRMED' });
        bc.close();
      }
      try {
        const hasQrOrPending =
          Boolean(localStorage.getItem('eqr_otp_active_qr')) ||
          Boolean(localStorage.getItem('eqr_otp_pending_challenge'));
        setHasSameBrowserTx(hasQrOrPending);
      } catch {
        setHasSameBrowserTx(false);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setMessage(err.message);
        if (err.status === 410) {
          setScanState('expired');
        } else if (err.status === 409) {
          setScanState('reused');
        } else if (err.status === 400 || err.status === 404) {
          setScanState('invalid');
        } else {
          setScanState('error');
        }
      } else {
        setScanState('error');
        setMessage('Failed to reach authentication server.');
      }
    } finally {
      processingRef.current = false;
    }
  };

  const startCameraScanner = async () => {
    setConfirmInfo(null);
    setScanState('scanning');
    setMessage('Requesting camera access and scanning for QR code...');
    processingRef.current = false;

    try {
      await stopCamera();
      const html5Qr = new Html5Qrcode('qr-reader-container');
      scannerRef.current = html5Qr;

      await html5Qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          submitScannedPayload(decodedText);
        },
        () => {
          // Per-frame scan miss ignored
        },
      );
    } catch {
      setScanState('error');
      setMessage(
        'Camera permission denied or no camera detected. You can upload a downloaded QR PNG image below instead.',
      );
    }
  };

  const handleCancelScan = async () => {
    await stopCamera();
    setScanState('idle');
    setMessage('Scanning cancelled. Start camera or upload a QR image when ready.');
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setConfirmInfo(null);
    setScanState('verifying');
    setMessage('Decoding uploaded QR image...');
    await stopCamera();

    let decoded = '';
    try {
      const html5Qr = new Html5Qrcode('qr-file-decoder');
      decoded = await html5Qr.scanFile(file, false);
      try {
        html5Qr.clear();
      } catch {
        // Ignore clear errors for file-only instance
      }
    } catch {
      setScanState('invalid');
      setMessage('Could not detect a valid QR code inside the selected image.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (fileInputRef.current) fileInputRef.current.value = '';
    await submitScannedPayload(decoded);
  };

  const handleContinueToOtp = async () => {
    try {
      // 1. If the primary login tab already moved to Step 3 and saved eqr_otp_pending_challenge, use it directly
      const existingPendingRaw = localStorage.getItem('eqr_otp_pending_challenge');
      if (existingPendingRaw) {
        const existingPending = JSON.parse(existingPendingRaw);
        if (existingPending?.challengeId) {
          setPendingChallenge(existingPending);
          navigate('/verify-otp');
          return;
        }
      }

      // 2. Otherwise query qrStatus using eqr_otp_active_qr and transition to Step 3
      const raw = localStorage.getItem('eqr_otp_active_qr');
      if (!raw) {
        setScanState('error');
        setMessage('Pending login session not found in this browser. Please switch to your primary login window.');
        return;
      }
      const saved = JSON.parse(raw) as {
        qrData: { challenge_id: string };
        maskedEmail: string;
        portal: 'user' | 'admin';
      };
      const statusRes = await authApi.qrStatus(saved.qrData.challenge_id);
      if (statusRes.otp_required) {
        setPendingChallenge({
          challengeId: statusRes.challenge_id,
          maskedEmail: statusRes.masked_email || saved.maskedEmail,
          portal: saved.portal,
          otpExpiresAt: statusRes.otp_expires_at,
          otpRemainingSeconds: statusRes.otp_remaining_seconds,
          resendCooldownSeconds: statusRes.resend_cooldown_seconds,
        });
        localStorage.removeItem('eqr_otp_active_qr');
        navigate('/verify-otp');
        return;
      }
      setScanState('error');
      setMessage('Waiting for challenge verification status. Please return to your login tab.');
    } catch (err) {
      setScanState('error');
      setMessage(
        err instanceof ApiError
          ? err.message
          : 'Could not load OTP step in this tab. Please switch back to your login tab or log in again.',
      );
    }
  };

  return (
    <PublicLayout>
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <div className="glass-panel p-6 sm:p-10">
          <div className="mb-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-electric-600/15 to-apricot-300/30 border border-apricot-300/70 dark:from-electric-600/20 dark:to-apricot-400/20 dark:border-apricot-300/30">
                <QrCode className="h-5 w-5 text-electric-600 dark:text-apricot-300" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Authorised QR Scanner</h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">Confirm a pending login challenge from this device</p>
              </div>
            </div>
            <Link to="/login" className="btn-secondary text-xs py-2 px-3">
              Back to Login
            </Link>
          </div>

          {/* Camera Viewport */}
          <div className="relative overflow-hidden rounded-2xl border border-apricot-200/80 bg-apricot-50/60 p-4 dark:border-blue-800/70 dark:bg-navy-950">
            <div id="qr-reader-container" className="mx-auto min-h-[260px] w-full max-w-md overflow-hidden rounded-xl" />
            <div id="qr-file-decoder" className="sr-only" />

            {scanState === 'idle' && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-apricot-50/90 p-6 text-center dark:bg-navy-950/90">
                <Camera className="h-12 w-12 text-apricot-500 opacity-90 dark:text-apricot-300" />
                <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">Camera Preview Ready</p>
                <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
                  Click &ldquo;Start Camera Scanner&rdquo; to request permission and scan the login QR code.
                </p>
              </div>
            )}

            {scanState === 'scanning' && (
              <div className="pointer-events-none absolute inset-x-12 top-6 h-0.5 bg-gradient-to-r from-electric-500 via-apricot-400 to-electric-500 shadow-[0_0_12px_#fb923c] animate-scanline" />
            )}

            {scanState === 'verifying' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-100/95 p-6 text-center dark:bg-navy-950/90">
                <Loader2 className="h-10 w-10 animate-spin text-electric-600 dark:text-electric-400" />
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">{message}</p>
              </div>
            )}

            {scanState === 'success' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/95 p-6 text-center dark:bg-navy-950/95">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 border border-emerald-500/35 animate-bounce dark:bg-emerald-500/20 dark:border-emerald-500/40">
                  <CheckCircle2 className="h-9 w-9 text-emerald-600 dark:text-emerald-400" />
                </div>
                <h2 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">QR Challenge Confirmed!</h2>
                <p className="mt-1 max-w-sm text-sm text-emerald-700 dark:text-emerald-200">{message}</p>
                {confirmInfo && (
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                    OTP sent to <span className="font-semibold text-slate-900 dark:text-slate-200">{confirmInfo.masked_email}</span>.
                    {hasSameBrowserTx
                      ? ' Continue to Step 3 below or switch back to your login tab.'
                      : ' Return to your primary login window to enter the 6-digit code.'}
                  </p>
                )}
                {hasSameBrowserTx && (
                  <button type="button" onClick={handleContinueToOtp} className="btn-primary mt-4 text-xs py-2 px-4">
                    Continue to Step 3: Enter OTP
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Status Notifications */}
          {scanState === 'expired' && (
            <div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div>
                <p className="font-semibold">Expired QR Challenge</p>
                <p className="text-xs text-amber-700 dark:text-amber-200/80 mt-0.5">{message}</p>
              </div>
            </div>
          )}

          {scanState === 'reused' && (
            <div className="mt-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
              <div>
                <p className="font-semibold">Already Used QR Code (Replay Blocked)</p>
                <p className="text-xs text-rose-700 dark:text-rose-200/80 mt-0.5">{message}</p>
              </div>
            </div>
          )}

          {scanState === 'invalid' && (
            <div className="mt-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
              <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
              <div>
                <p className="font-semibold">Invalid QR Code</p>
                <p className="text-xs text-rose-700 dark:text-rose-200/80 mt-0.5">{message}</p>
              </div>
            </div>
          )}

          {scanState === 'error' && (
            <div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>{message}</span>
            </div>
          )}

          {/* Action Controls */}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {scanState !== 'scanning' ? (
              <button type="button" onClick={startCameraScanner} className="btn-primary flex-1">
                <Camera className="h-4 w-4" />
                {scanState === 'idle' ? 'Start Camera Scanner' : 'Scan Again'}
              </button>
            ) : (
              <button type="button" onClick={handleCancelScan} className="btn-secondary flex-1 border-rose-300 text-rose-700 dark:border-rose-500/40 dark:text-rose-200">
                <RotateCcw className="h-4 w-4" />
                Cancel Scan
              </button>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-secondary"
            >
              <Upload className="h-4 w-4" />
              Upload QR Image
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImageUpload}
            />
          </div>
        </div>
      </div>
    </PublicLayout>
  );
};
