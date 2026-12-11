import { getSettings } from '../config/env.js';
import { getDb, sqlBool } from '../db/index.js';
import {
  createOtpVerifier,
  generateSixDigitOtp,
  newUuid,
  verifyOtpVerifier,
} from '../security/tokens.js';
import { ensureUtc, toBool } from '../utils/sanitization.js';
import { recordAuthEvent } from './auditService.js';
import { emailService } from './emailService.js';

export async function issueOtpForChallenge({
  user,
  challenge,
  ipAddress,
  userAgent,
  isResend = false,
}) {
  const settings = getSettings();
  const db = getDb();
  const now = new Date();

  const latestOtp = await db.queryOne(
    `SELECT * FROM otp_verifications
     WHERE challenge_id = $1
     ORDER BY created_at DESC
     LIMIT 1`,
    [challenge.id],
  );

  if (isResend && latestOtp) {
    const lastSent = ensureUtc(latestOtp.last_sent_at);
    const elapsedSeconds = (now.getTime() - lastSent.getTime()) / 1000;
    if (elapsedSeconds < settings.OTP_RESEND_COOLDOWN_SECONDS) {
      const waitSeconds = Math.max(1, Math.floor(settings.OTP_RESEND_COOLDOWN_SECONDS - elapsedSeconds));
      return {
        error: `Please wait ${waitSeconds} seconds before requesting another OTP.`,
        statusCode: 429,
        otpRecord: null,
      };
    }
  }

  const otpCode = generateSixDigitOtp();
  const verifier = createOtpVerifier(otpCode, challenge.id, user.id);
  const expiresAt = new Date(now.getTime() + settings.OTP_EXPIRE_SECONDS * 1000);
  const otpId = newUuid();

  await db.withTransaction(async (tx) => {
    if (isResend && latestOtp && !toBool(latestOtp.is_verified)) {
      const expiredAt = new Date(now.getTime() - 1000);
      await tx.execute('UPDATE otp_verifications SET expires_at = $1 WHERE id = $2', [
        expiredAt.toISOString(),
        latestOtp.id,
      ]);
    }

    await tx.execute(
      `INSERT INTO otp_verifications
        (id, user_id, challenge_id, otp_verifier, expires_at, attempts, is_verified, created_at, last_sent_at)
       VALUES ($1, $2, $3, $4, $5, 0, $6, $7, $8)`,
      [
        otpId,
        user.id,
        challenge.id,
        verifier,
        expiresAt.toISOString(),
        sqlBool(false),
        now.toISOString(),
        now.toISOString(),
      ],
    );

    await recordAuthEvent(
      {
        userId: user.id,
        emailAttempted: user.email,
        eventType: isResend ? 'OTP_RESENT' : 'OTP_ISSUED',
        status: 'success',
        ipAddress,
        userAgent,
        createdAt: now,
      },
      tx,
    );

    await emailService.sendOtpEmail({
      toEmail: user.email,
      userName: user.full_name,
      otpCode,
      expireSeconds: settings.OTP_EXPIRE_SECONDS,
    });
  });

  const otpRecord = await db.queryOne('SELECT * FROM otp_verifications WHERE id = $1', [otpId]);
  return { error: null, statusCode: 200, otpRecord };
}

export async function verifyOtpForChallenge({
  user,
  challenge,
  otpCode,
  ipAddress,
  userAgent,
}) {
  const settings = getSettings();
  const db = getDb();
  const now = new Date();

  if (challenge.status === 'consumed') {
    await recordAuthEvent({
      userId: user.id,
      emailAttempted: user.email,
      eventType: 'OTP_REUSE_BLOCKED',
      status: 'failure',
      failureReason: 'Challenge and OTP already consumed',
      ipAddress,
      userAgent,
    });
    return {
      error: 'This verification session has already been completed.',
      statusCode: 409,
    };
  }

  if (challenge.status !== 'verified') {
    return {
      error: 'QR verification must be completed before verifying OTP.',
      statusCode: 400,
    };
  }

  const otpRecord = await db.queryOne(
    `SELECT * FROM otp_verifications
     WHERE challenge_id = $1 AND user_id = $2
     ORDER BY created_at DESC
     LIMIT 1`,
    [challenge.id, user.id],
  );

  if (!otpRecord) {
    return {
      error: 'No active OTP verification found. Please request a new OTP.',
      statusCode: 404,
    };
  }

  if (toBool(otpRecord.is_verified)) {
    await recordAuthEvent({
      userId: user.id,
      emailAttempted: user.email,
      eventType: 'OTP_REUSE_BLOCKED',
      status: 'failure',
      failureReason: 'OTP already used',
      ipAddress,
      userAgent,
    });
    return {
      error: 'This OTP has already been used.',
      statusCode: 409,
    };
  }

  if (Number(otpRecord.attempts) >= settings.OTP_MAX_ATTEMPTS) {
    await recordAuthEvent({
      userId: user.id,
      emailAttempted: user.email,
      eventType: 'OTP_MAX_ATTEMPTS',
      status: 'failure',
      failureReason: 'Maximum OTP attempts exceeded',
      ipAddress,
      userAgent,
    });
    return {
      error: 'Maximum incorrect OTP attempts exceeded. Please resend a new OTP or start a new login.',
      statusCode: 429,
    };
  }

  if (ensureUtc(otpRecord.expires_at) <= now) {
    await recordAuthEvent({
      userId: user.id,
      emailAttempted: user.email,
      eventType: 'OTP_EXPIRED',
      status: 'failure',
      failureReason: 'OTP expired',
      ipAddress,
      userAgent,
    });
    return {
      error: 'This OTP has expired. Please request a new OTP.',
      statusCode: 410,
    };
  }

  if (!verifyOtpVerifier(otpCode, challenge.id, user.id, otpRecord.otp_verifier)) {
    const newAttempts = Number(otpRecord.attempts) + 1;
    const remaining = Math.max(0, settings.OTP_MAX_ATTEMPTS - newAttempts);
    const event = remaining === 0 ? 'OTP_MAX_ATTEMPTS' : 'OTP_FAILED';
    const reason =
      remaining === 0
        ? 'Maximum incorrect OTP attempts reached'
        : `Incorrect OTP (${remaining} attempts left)`;

    await db.withTransaction(async (tx) => {
      await tx.execute('UPDATE otp_verifications SET attempts = $1 WHERE id = $2', [
        newAttempts,
        otpRecord.id,
      ]);
      await recordAuthEvent(
        {
          userId: user.id,
          emailAttempted: user.email,
          eventType: event,
          status: 'failure',
          failureReason: reason,
          ipAddress,
          userAgent,
        },
        tx,
      );
    });

    if (remaining === 0) {
      return {
        error: 'Maximum incorrect OTP attempts exceeded. Please resend a new OTP or restart login.',
        statusCode: 429,
      };
    }
    return {
      error: `Invalid OTP code. ${remaining} attempt(s) remaining.`,
      statusCode: 400,
    };
  }

  await db.withTransaction(async (tx) => {
    await tx.execute('UPDATE otp_verifications SET is_verified = $1 WHERE id = $2', [
      sqlBool(true),
      otpRecord.id,
    ]);
    await tx.execute("UPDATE qr_challenges SET status = 'consumed' WHERE id = $1", [challenge.id]);
    if (!toBool(user.email_verified)) {
      await tx.execute('UPDATE users SET email_verified = $1 WHERE id = $2', [
        sqlBool(true),
        user.id,
      ]);
    }
    await recordAuthEvent(
      {
        userId: user.id,
        emailAttempted: user.email,
        eventType: 'OTP_VERIFIED',
        status: 'success',
        ipAddress,
        userAgent,
        createdAt: now,
      },
      tx,
    );
  });

  return { error: null, statusCode: 200 };
}
