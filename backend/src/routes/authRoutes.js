import express from 'express';
import { z } from 'zod';
import { getSettings } from '../config/env.js';
import { getDb } from '../db/index.js';
import {
  checkRateLimit,
  getCurrentSessionAndUser,
  getPendingTransaction,
} from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import {
  authenticateCredentials,
  completePasswordReset,
  createAuthenticatedSession,
  registerUser,
  requestPasswordResetOtp,
  resendPasswordResetOtp,
  revokeSession,
  verifyPasswordResetOtp,
} from '../services/authService.js';
import { EmailDeliveryError } from '../services/emailService.js';
import { issueOtpForChallenge, verifyOtpForChallenge } from '../services/otpService.js';
import { createQrChallenge, validateAndConsumeQrChallenge } from '../services/qrService.js';
import {
  ensureUtc,
  extractClientIp,
  extractUserAgent,
  maskEmail,
  toBool,
  toIsoUtc,
} from '../utils/sanitization.js';

const router = express.Router();

function toUserOut(user) {
  return {
    id: user.id,
    full_name: user.full_name,
    email: user.email,
    mobile_number: user.mobile_number,
    role: user.role,
    is_active: toBool(user.is_active),
    email_verified: toBool(user.email_verified),
    created_at: toIsoUtc(user.created_at),
  };
}

function cookieOptions(httpOnly, maxAgeSeconds) {
  const settings = getSettings();
  const opts = {
    httpOnly,
    secure: settings.COOKIE_SECURE,
    sameSite: settings.COOKIE_SAMESITE,
    path: '/',
  };
  if (maxAgeSeconds !== undefined) {
    opts.maxAge = maxAgeSeconds * 1000;
  }
  if (settings.COOKIE_DOMAIN) {
    opts.domain = settings.COOKIE_DOMAIN;
  }
  return opts;
}

const registerSchema = z
  .object({
    full_name: z.string().min(2).max(120),
    email: z.string().email(),
    mobile_number: z.string().min(7).max(24),
    password: z.string().min(8).max(128),
    confirm_password: z.string().min(8).max(128),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: 'Passwords do not match.',
    path: ['confirm_password'],
  });

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
  portal: z.enum(['user', 'admin']).default('user'),
});

const qrConfirmSchema = z.object({
  challenge_token: z.string().min(16).max(256),
});

const otpVerifySchema = z.object({
  challenge_id: z.string().min(10).max(64),
  otp_code: z.string().regex(/^\d{6}$/, 'OTP code must be 6 digits.'),
});

const otpResendSchema = z.object({
  challenge_id: z.string().min(10).max(64),
});

const forgotPasswordSchema = z.object({
  email: z.string().email(),
  portal: z.enum(['user', 'admin']).default('user'),
});

const forgotPasswordResendSchema = z.object({
  reset_id: z.string().min(10).max(64),
});

const forgotPasswordVerifySchema = z.object({
  reset_id: z.string().min(10).max(64),
  otp_code: z.string().regex(/^\d{6}$/, 'OTP code must be 6 digits.'),
});

const forgotPasswordResetSchema = z
  .object({
    reset_id: z.string().min(10).max(64),
    reset_token: z.string().min(16).max(256),
    new_password: z.string().min(8).max(128),
    confirm_password: z.string().min(8).max(128),
  })
  .refine((data) => data.new_password === data.confirm_password, {
    message: 'New passwords do not match.',
    path: ['confirm_password'],
  });

router.post(
  '/register',
  checkRateLimit('register', 10, 60),
  validateBody(registerSchema),
  async (req, res, next) => {
    try {
      const payload = req.validatedBody;
      const { error, statusCode, user } = await registerUser({
        fullName: payload.full_name,
        email: payload.email,
        mobileNumber: payload.mobile_number,
        password: payload.password,
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      });
      if (error || !user) {
        return res.status(statusCode).json({ detail: error || 'Registration failed.' });
      }
      return res.status(201).json({
        message: 'Account registered successfully. Please log in to continue.',
        user_id: user.id,
        email: user.email,
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/login',
  checkRateLimit('login', 15, 60),
  validateBody(loginSchema),
  async (req, res, next) => {
    try {
      const settings = getSettings();
      const payload = req.validatedBody;
      const { error, statusCode, user, transactionId, pendingTxToken } =
        await authenticateCredentials({
          email: payload.email,
          password: payload.password,
          portal: payload.portal,
          ipAddress: extractClientIp(req),
          userAgent: extractUserAgent(req),
        });

      if (error || !user || !transactionId || !pendingTxToken) {
        return res.status(statusCode).json({ detail: error || 'Authentication failed.' });
      }

      res.cookie(
        'pending_auth_tx',
        pendingTxToken,
        cookieOptions(true, settings.PENDING_TX_EXPIRE_SECONDS),
      );

      return res.status(200).json({
        message: 'Credentials verified. Proceed with QR authentication.',
        requires_qr: true,
        transaction_id: transactionId,
        masked_email: maskEmail(user.email),
        user_name: user.full_name,
        role: user.role,
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/qr/generate',
  checkRateLimit('qr_generate', 15, 60),
  getPendingTransaction,
  async (req, res, next) => {
    try {
      const settings = getSettings();
      const { user, payload } = req.pendingTx;
      const { challenge, qrImageBase64 } = await createQrChallenge({
        user,
        transactionId: payload.tx_id,
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      });
      return res.status(200).json({
        challenge_id: challenge.id,
        qr_image_base64: qrImageBase64,
        expires_at: toIsoUtc(challenge.expires_at),
        expires_in_seconds: settings.QR_EXPIRE_SECONDS,
        status: challenge.status,
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/qr/confirm',
  checkRateLimit('qr_confirm', 20, 60),
  validateBody(qrConfirmSchema),
  async (req, res, next) => {
    try {
      const ip = extractClientIp(req);
      const ua = extractUserAgent(req);
      const { error, statusCode, challenge } = await validateAndConsumeQrChallenge({
        challengeToken: req.validatedBody.challenge_token,
        ipAddress: ip,
        userAgent: ua,
      });

      if (error || !challenge) {
        return res.status(statusCode).json({ detail: error || 'QR validation failed.' });
      }

      const db = getDb();
      const user = await db.queryOne('SELECT * FROM users WHERE id = $1', [challenge.user_id]);
      if (!user) {
        return res.status(404).json({ detail: 'User not found.' });
      }

      let otpResult;
      try {
        otpResult = await issueOtpForChallenge({
          user,
          challenge,
          ipAddress: ip,
          userAgent: ua,
          isResend: false,
        });
      } catch (err) {
        if (err instanceof EmailDeliveryError) {
          return res.status(502).json({ detail: err.message });
        }
        throw err;
      }

      if (otpResult.error) {
        return res.status(otpResult.statusCode).json({ detail: otpResult.error });
      }

      const settings = getSettings();
      return res.status(200).json({
        message: 'QR challenge verified. A 6-digit OTP has been sent to your registered email.',
        status: challenge.status,
        masked_email: maskEmail(user.email),
        otp_expires_in_seconds: settings.OTP_EXPIRE_SECONDS,
        email_sent: true,
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/qr/status/:challenge_id', getPendingTransaction, async (req, res, next) => {
  try {
    const settings = getSettings();
    const db = getDb();
    const { user, payload } = req.pendingTx;
    const challengeId = req.params.challenge_id;

    const challenge = await db.queryOne(
      `SELECT * FROM qr_challenges
       WHERE id = $1 AND user_id = $2 AND transaction_id = $3`,
      [challengeId, user.id, payload.tx_id],
    );
    if (!challenge) {
      return res.status(404).json({ detail: 'QR challenge not found.' });
    }

    const now = new Date();
    const expiresAt = ensureUtc(challenge.expires_at);
    const remaining = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));

    let status = challenge.status;
    if (status === 'pending' && remaining === 0) {
      status = 'expired';
      await db.execute("UPDATE qr_challenges SET status = 'expired' WHERE id = $1", [challenge.id]);
    }

    const otpRequired = status === 'verified';
    let otpExpiresAt = null;
    let otpRemaining = null;
    let resendCooldown = null;

    if (otpRequired) {
      const latestOtp = await db.queryOne(
        `SELECT * FROM otp_verifications
         WHERE challenge_id = $1 AND user_id = $2
         ORDER BY created_at DESC
         LIMIT 1`,
        [challenge.id, user.id],
      );
      if (latestOtp) {
        const otpExp = ensureUtc(latestOtp.expires_at);
        otpExpiresAt = otpExp.toISOString();
        otpRemaining = Math.max(0, Math.floor((otpExp.getTime() - now.getTime()) / 1000));
        const elapsedSinceSend = (now.getTime() - ensureUtc(latestOtp.last_sent_at).getTime()) / 1000;
        resendCooldown = Math.max(0, Math.floor(settings.OTP_RESEND_COOLDOWN_SECONDS - elapsedSinceSend));
      }
    }

    return res.status(200).json({
      challenge_id: challenge.id,
      status,
      expires_at: expiresAt.toISOString(),
      remaining_seconds: remaining,
      otp_required: otpRequired,
      masked_email: otpRequired ? maskEmail(user.email) : null,
      otp_expires_at: otpExpiresAt,
      otp_remaining_seconds: otpRemaining,
      resend_cooldown_seconds: resendCooldown,
    });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/otp/verify',
  checkRateLimit('otp_verify', 20, 60),
  getPendingTransaction,
  validateBody(otpVerifySchema),
  async (req, res, next) => {
    try {
      const settings = getSettings();
      const db = getDb();
      const { user, payload: txPayload } = req.pendingTx;
      const body = req.validatedBody;

      const challenge = await db.queryOne(
        `SELECT * FROM qr_challenges
         WHERE id = $1 AND user_id = $2 AND transaction_id = $3`,
        [body.challenge_id, user.id, txPayload.tx_id],
      );
      if (!challenge) {
        return res.status(404).json({ detail: 'Authentication challenge not found.' });
      }

      const ip = extractClientIp(req);
      const ua = extractUserAgent(req);
      const verifyResult = await verifyOtpForChallenge({
        user,
        challenge,
        otpCode: body.otp_code,
        ipAddress: ip,
        userAgent: ua,
      });

      if (verifyResult.error) {
        return res.status(verifyResult.statusCode).json({ detail: verifyResult.error });
      }

      const { rawSessionToken, csrfToken } = await createAuthenticatedSession({
        user,
        ipAddress: ip,
        userAgent: ua,
      });

      const freshUser = await db.queryOne('SELECT * FROM users WHERE id = $1', [user.id]);
      const maxAgeSec = settings.SESSION_EXPIRE_HOURS * 3600;

      res.cookie('session_id', rawSessionToken, cookieOptions(true, maxAgeSec));
      res.cookie('csrf_token', csrfToken, cookieOptions(false, maxAgeSec));
      res.clearCookie('pending_auth_tx', { path: '/' });

      return res.status(200).json({
        message: 'Authentication successful.',
        authenticated: true,
        user: toUserOut(freshUser || user),
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/otp/resend',
  checkRateLimit('otp_resend', 10, 60),
  getPendingTransaction,
  validateBody(otpResendSchema),
  async (req, res, next) => {
    try {
      const settings = getSettings();
      const db = getDb();
      const { user, payload: txPayload } = req.pendingTx;
      const body = req.validatedBody;

      const challenge = await db.queryOne(
        `SELECT * FROM qr_challenges
         WHERE id = $1 AND user_id = $2 AND transaction_id = $3`,
        [body.challenge_id, user.id, txPayload.tx_id],
      );
      if (!challenge) {
        return res.status(404).json({ detail: 'Authentication challenge not found.' });
      }
      if (challenge.status !== 'verified') {
        return res.status(400).json({ detail: 'QR challenge must be verified first.' });
      }

      let issueResult;
      try {
        issueResult = await issueOtpForChallenge({
          user,
          challenge,
          ipAddress: extractClientIp(req),
          userAgent: extractUserAgent(req),
          isResend: true,
        });
      } catch (err) {
        if (err instanceof EmailDeliveryError) {
          return res.status(502).json({ detail: err.message });
        }
        throw err;
      }

      if (issueResult.error || !issueResult.otpRecord) {
        return res
          .status(issueResult.statusCode)
          .json({ detail: issueResult.error || 'Could not resend OTP.' });
      }

      return res.status(200).json({
        message: 'A new 6-digit OTP has been sent to your registered email.',
        masked_email: maskEmail(user.email),
        otp_expires_at: toIsoUtc(issueResult.otpRecord.expires_at),
        otp_remaining_seconds: settings.OTP_EXPIRE_SECONDS,
        resend_cooldown_seconds: settings.OTP_RESEND_COOLDOWN_SECONDS,
        email_sent: true,
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/me', getCurrentSessionAndUser, (req, res) => {
  return res.status(200).json(toUserOut(req.currentUser));
});

router.post('/logout', getCurrentSessionAndUser, async (req, res, next) => {
  try {
    await revokeSession({
      session: req.authSession,
      user: req.currentUser,
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    res.clearCookie('session_id', { path: '/' });
    res.clearCookie('csrf_token', { path: '/' });
    res.clearCookie('pending_auth_tx', { path: '/' });
    return res.status(200).json({ message: 'Logged out successfully.' });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/forgot-password',
  checkRateLimit('forgot_password', 5, 60),
  validateBody(forgotPasswordSchema),
  async (req, res, next) => {
    try {
      const settings = getSettings();
      const body = req.validatedBody;
      let result;
      try {
        result = await requestPasswordResetOtp({
          email: body.email,
          portal: body.portal,
          ipAddress: extractClientIp(req),
          userAgent: extractUserAgent(req),
        });
      } catch (err) {
        if (err instanceof EmailDeliveryError) {
          return res.status(502).json({ detail: err.message });
        }
        throw err;
      }

      if (result.error || !result.resetRecord || !result.user) {
        return res
          .status(result.statusCode)
          .json({ detail: result.error || 'Could not send password reset OTP.' });
      }

      return res.status(200).json({
        message: 'A 6-digit password reset OTP has been sent to your registered email.',
        reset_id: result.resetRecord.id,
        masked_email: maskEmail(result.user.email),
        otp_expires_in_seconds: settings.OTP_EXPIRE_SECONDS,
        resend_cooldown_seconds: settings.OTP_RESEND_COOLDOWN_SECONDS,
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/forgot-password/resend',
  checkRateLimit('forgot_password_resend', 5, 60),
  validateBody(forgotPasswordResendSchema),
  async (req, res, next) => {
    try {
      const settings = getSettings();
      let result;
      try {
        result = await resendPasswordResetOtp({
          resetId: req.validatedBody.reset_id,
          ipAddress: extractClientIp(req),
          userAgent: extractUserAgent(req),
        });
      } catch (err) {
        if (err instanceof EmailDeliveryError) {
          return res.status(502).json({ detail: err.message });
        }
        throw err;
      }

      if (result.error || !result.resetRecord || !result.user) {
        return res
          .status(result.statusCode)
          .json({ detail: result.error || 'Could not resend password reset OTP.' });
      }

      return res.status(200).json({
        message: 'A new 6-digit password reset OTP has been sent to your registered email.',
        reset_id: result.resetRecord.id,
        masked_email: maskEmail(result.user.email),
        otp_expires_in_seconds: settings.OTP_EXPIRE_SECONDS,
        resend_cooldown_seconds: settings.OTP_RESEND_COOLDOWN_SECONDS,
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/forgot-password/verify-otp',
  checkRateLimit('forgot_password_verify', 15, 60),
  validateBody(forgotPasswordVerifySchema),
  async (req, res, next) => {
    try {
      const body = req.validatedBody;
      const result = await verifyPasswordResetOtp({
        resetId: body.reset_id,
        otpCode: body.otp_code,
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      });

      if (result.error || !result.resetToken) {
        return res
          .status(result.statusCode)
          .json({ detail: result.error || 'OTP verification failed.' });
      }

      return res.status(200).json({
        message: 'OTP verified. Please enter your new password.',
        verified: true,
        reset_token: result.resetToken,
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/forgot-password/reset',
  checkRateLimit('forgot_password_reset', 10, 60),
  validateBody(forgotPasswordResetSchema),
  async (req, res, next) => {
    try {
      const body = req.validatedBody;
      const result = await completePasswordReset({
        resetId: body.reset_id,
        resetToken: body.reset_token,
        newPassword: body.new_password,
        confirmPassword: body.confirm_password,
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      });

      if (result.error) {
        return res.status(result.statusCode).json({ detail: result.error });
      }

      return res.status(200).json({
        message:
          'Password has been reset successfully. You can now log in with your new password.',
      });
    } catch (err) {
      return next(err);
    }
  },
);

export default router;
