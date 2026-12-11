import { getSettings } from '../config/env.js';
import { getDb, sqlBool } from '../db/index.js';
import {
  hashPassword,
  needsRehash,
  validatePasswordStrength,
  verifyPassword,
} from '../security/passwords.js';
import {
  createOtpVerifier,
  generateOpaqueToken,
  generateSixDigitOtp,
  hashSessionToken,
  hmacDigest,
  newUuid,
  safeEqualStrings,
  signPendingTransaction,
  verifyOtpVerifier,
} from '../security/tokens.js';
import {
  ensureUtc,
  normalizeEmail,
  sanitizeText,
  toBool,
  validateAndNormalizePhone,
} from '../utils/sanitization.js';
import { recordAuthEvent } from './auditService.js';
import { emailService } from './emailService.js';

export async function registerUser({
  fullName,
  email,
  mobileNumber,
  password,
  ipAddress,
  userAgent,
}) {
  const db = getDb();
  const cleanEmail = normalizeEmail(email);
  const cleanName = sanitizeText(fullName, 120);
  if (cleanName.length < 2) {
    return { error: 'Full name must be at least 2 characters.', statusCode: 400, user: null };
  }

  const phoneCheck = validateAndNormalizePhone(mobileNumber);
  if (!phoneCheck.valid) {
    return { error: phoneCheck.value, statusCode: 400, user: null };
  }

  const pwCheck = validatePasswordStrength(password);
  if (!pwCheck.valid) {
    return { error: pwCheck.error, statusCode: 400, user: null };
  }

  const existing = await db.queryOne('SELECT id FROM users WHERE email = $1', [cleanEmail]);
  if (existing) {
    await recordAuthEvent({
      emailAttempted: cleanEmail,
      eventType: 'REGISTRATION_FAILED',
      status: 'failure',
      failureReason: 'Email already registered',
      ipAddress,
      userAgent,
    });
    return {
      error: 'An account with this email address already exists.',
      statusCode: 409,
      user: null,
    };
  }

  const userId = newUuid();
  const passwordHash = await hashPassword(password);
  const now = new Date();

  await db.withTransaction(async (tx) => {
    await tx.execute(
      `INSERT INTO users
        (id, full_name, email, mobile_number, password_hash, role, is_active, email_verified, created_at)
       VALUES ($1, $2, $3, $4, $5, 'user', $6, $7, $8)`,
      [
        userId,
        cleanName,
        cleanEmail,
        phoneCheck.value,
        passwordHash,
        sqlBool(true),
        sqlBool(false),
        now.toISOString(),
      ],
    );

    await recordAuthEvent(
      {
        userId,
        emailAttempted: cleanEmail,
        eventType: 'REGISTRATION_SUCCESS',
        status: 'success',
        ipAddress,
        userAgent,
        createdAt: now,
      },
      tx,
    );
  });

  const user = await db.queryOne('SELECT * FROM users WHERE id = $1', [userId]);
  return { error: null, statusCode: 201, user };
}

export async function authenticateCredentials({
  email,
  password,
  portal,
  ipAddress,
  userAgent,
}) {
  const settings = getSettings();
  const db = getDb();
  const cleanEmail = normalizeEmail(email);
  const user = await db.queryOne('SELECT * FROM users WHERE email = $1', [cleanEmail]);

  const validPw = user ? await verifyPassword(password, user.password_hash) : false;
  if (!user || !validPw) {
    await recordAuthEvent({
      userId: user ? user.id : null,
      emailAttempted: cleanEmail,
      eventType: 'LOGIN_FAILED',
      status: 'failure',
      failureReason: 'Invalid email or password',
      ipAddress,
      userAgent,
    });
    return {
      error: 'Invalid email address or password.',
      statusCode: 401,
      user: null,
      transactionId: null,
      pendingTxToken: null,
    };
  }

  if (!toBool(user.is_active)) {
    await recordAuthEvent({
      userId: user.id,
      emailAttempted: cleanEmail,
      eventType: 'LOGIN_FAILED',
      status: 'failure',
      failureReason: 'Account is deactivated',
      ipAddress,
      userAgent,
    });
    return {
      error: 'This account has been deactivated. Contact an administrator.',
      statusCode: 403,
      user: null,
      transactionId: null,
      pendingTxToken: null,
    };
  }

  if (portal === 'admin' && user.role !== 'admin') {
    await recordAuthEvent({
      userId: user.id,
      emailAttempted: cleanEmail,
      eventType: 'ADMIN_LOGIN_DENIED',
      status: 'failure',
      failureReason: 'Non-admin attempted administrator portal login',
      ipAddress,
      userAgent,
    });
    return {
      error: 'Administrator privileges are required to access this portal.',
      statusCode: 403,
      user: null,
      transactionId: null,
      pendingTxToken: null,
    };
  }

  const rehashNeeded = needsRehash(user.password_hash);
  const newHash = rehashNeeded ? await hashPassword(password) : null;

  const transactionId = generateOpaqueToken('tx_', 24);
  const pendingTxToken = signPendingTransaction(
    {
      tx_id: transactionId,
      user_id: user.id,
      role: user.role,
      portal,
    },
    settings.PENDING_TX_EXPIRE_SECONDS,
  );

  await db.withTransaction(async (tx) => {
    if (newHash) {
      await tx.execute('UPDATE users SET password_hash = $1 WHERE id = $2', [newHash, user.id]);
    }
    await recordAuthEvent(
      {
        userId: user.id,
        emailAttempted: cleanEmail,
        eventType: 'CREDENTIALS_VERIFIED',
        status: 'success',
        ipAddress,
        userAgent,
      },
      tx,
    );
  });

  return {
    error: null,
    statusCode: 200,
    user,
    transactionId,
    pendingTxToken,
  };
}

export async function createAuthenticatedSession({ user, ipAddress, userAgent }) {
  const settings = getSettings();
  const db = getDb();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + settings.SESSION_EXPIRE_HOURS * 3600 * 1000);
  const sessionId = newUuid();
  const rawSessionToken = generateOpaqueToken('sess_', 32);
  const csrfToken = generateOpaqueToken('csrf_', 24);
  const sessionHash = hashSessionToken(rawSessionToken);

  await db.withTransaction(async (tx) => {
    await tx.execute(
      `INSERT INTO user_sessions
        (id, user_id, session_hash, ip_address, user_agent, created_at, expires_at, revoked_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NULL)`,
      [
        sessionId,
        user.id,
        sessionHash,
        String(ipAddress || '').slice(0, 64),
        String(userAgent || '').slice(0, 500),
        now.toISOString(),
        expiresAt.toISOString(),
      ],
    );

    await recordAuthEvent(
      {
        userId: user.id,
        emailAttempted: user.email,
        eventType: 'LOGIN_SUCCESS',
        status: 'success',
        ipAddress,
        userAgent,
        createdAt: now,
      },
      tx,
    );
  });

  const session = await db.queryOne('SELECT * FROM user_sessions WHERE id = $1', [sessionId]);
  return { session, rawSessionToken, csrfToken };
}

export async function revokeSession({ session, user, ipAddress, userAgent }) {
  const db = getDb();
  const now = new Date();

  await db.withTransaction(async (tx) => {
    await tx.execute('UPDATE user_sessions SET revoked_at = $1 WHERE id = $2', [
      now.toISOString(),
      session.id,
    ]);
    await recordAuthEvent(
      {
        userId: user.id,
        emailAttempted: user.email,
        eventType: 'LOGOUT',
        status: 'success',
        ipAddress,
        userAgent,
        createdAt: now,
      },
      tx,
    );
  });
}

export async function requestPasswordResetOtp({ email, portal, ipAddress, userAgent }) {
  const settings = getSettings();
  const db = getDb();
  const now = new Date();
  const cleanEmail = normalizeEmail(email);

  const user = await db.queryOne('SELECT * FROM users WHERE email = $1', [cleanEmail]);
  if (!user) {
    await recordAuthEvent({
      emailAttempted: cleanEmail,
      eventType: 'PASSWORD_RESET_FAILED',
      status: 'failure',
      failureReason: 'Account not found',
      ipAddress,
      userAgent,
    });
    return {
      error: 'No registered account found with this email address.',
      statusCode: 404,
      resetRecord: null,
      user: null,
    };
  }

  if (!toBool(user.is_active)) {
    await recordAuthEvent({
      userId: user.id,
      emailAttempted: cleanEmail,
      eventType: 'PASSWORD_RESET_FAILED',
      status: 'failure',
      failureReason: 'Account is deactivated',
      ipAddress,
      userAgent,
    });
    return {
      error: 'This account has been deactivated. Contact an administrator.',
      statusCode: 403,
      resetRecord: null,
      user: null,
    };
  }

  if (portal === 'admin' && user.role !== 'admin') {
    await recordAuthEvent({
      userId: user.id,
      emailAttempted: cleanEmail,
      eventType: 'PASSWORD_RESET_FAILED',
      status: 'failure',
      failureReason: 'Non-admin account attempted admin password reset',
      ipAddress,
      userAgent,
    });
    return {
      error: 'Administrator privileges are required for this portal.',
      statusCode: 403,
      resetRecord: null,
      user: null,
    };
  }

  const latestReset = await db.queryOne(
    `SELECT * FROM password_reset_otps
     WHERE user_id = $1 AND is_consumed = $2
     ORDER BY created_at DESC
     LIMIT 1`,
    [user.id, sqlBool(false)],
  );

  if (latestReset) {
    const elapsed = (now.getTime() - ensureUtc(latestReset.last_sent_at).getTime()) / 1000;
    if (elapsed < settings.OTP_RESEND_COOLDOWN_SECONDS) {
      const waitSeconds = Math.max(1, Math.floor(settings.OTP_RESEND_COOLDOWN_SECONDS - elapsed));
      return {
        error: `Please wait ${waitSeconds} seconds before requesting another OTP.`,
        statusCode: 429,
        resetRecord: null,
        user: null,
      };
    }
  }

  const resetId = newUuid();
  const otpCode = generateSixDigitOtp();
  const verifier = createOtpVerifier(otpCode, resetId, user.id);
  const expiresAt = new Date(now.getTime() + settings.OTP_EXPIRE_SECONDS * 1000);

  await db.withTransaction(async (tx) => {
    if (latestReset) {
      const expiredAt = new Date(now.getTime() - 1000);
      await tx.execute(
        'UPDATE password_reset_otps SET is_consumed = $1, expires_at = $2 WHERE user_id = $3 AND is_consumed = $4',
        [sqlBool(true), expiredAt.toISOString(), user.id, sqlBool(false)],
      );
    }

    await tx.execute(
      `INSERT INTO password_reset_otps
        (id, user_id, otp_verifier, reset_token_hash, expires_at, attempts, is_verified, is_consumed, created_at, last_sent_at)
       VALUES ($1, $2, $3, NULL, $4, 0, $5, $6, $7, $8)`,
      [
        resetId,
        user.id,
        verifier,
        expiresAt.toISOString(),
        sqlBool(false),
        sqlBool(false),
        now.toISOString(),
        now.toISOString(),
      ],
    );

    await recordAuthEvent(
      {
        userId: user.id,
        emailAttempted: user.email,
        eventType: 'PASSWORD_RESET_OTP_ISSUED',
        status: 'success',
        ipAddress,
        userAgent,
        createdAt: now,
      },
      tx,
    );

    await emailService.sendPasswordResetEmail({
      toEmail: user.email,
      userName: user.full_name,
      otpCode,
      expireSeconds: settings.OTP_EXPIRE_SECONDS,
    });
  });

  const resetRecord = await db.queryOne('SELECT * FROM password_reset_otps WHERE id = $1', [resetId]);
  return { error: null, statusCode: 200, resetRecord, user };
}

export async function resendPasswordResetOtp({ resetId, ipAddress, userAgent }) {
  const settings = getSettings();
  const db = getDb();
  const now = new Date();

  const resetRecord = await db.queryOne('SELECT * FROM password_reset_otps WHERE id = $1', [resetId]);
  if (!resetRecord) {
    return {
      error: 'Password reset session not found. Please start again.',
      statusCode: 404,
      resetRecord: null,
      user: null,
    };
  }
  if (toBool(resetRecord.is_consumed)) {
    return {
      error: 'This password reset session has already been completed.',
      statusCode: 409,
      resetRecord: null,
      user: null,
    };
  }
  if (toBool(resetRecord.is_verified)) {
    return {
      error: 'OTP has already been verified. Please set your new password.',
      statusCode: 400,
      resetRecord: null,
      user: null,
    };
  }

  const user = await db.queryOne('SELECT * FROM users WHERE id = $1', [resetRecord.user_id]);
  if (!user || !toBool(user.is_active)) {
    return {
      error: 'User account is inactive or unavailable.',
      statusCode: 403,
      resetRecord: null,
      user: null,
    };
  }

  const elapsed = (now.getTime() - ensureUtc(resetRecord.last_sent_at).getTime()) / 1000;
  if (elapsed < settings.OTP_RESEND_COOLDOWN_SECONDS) {
    const waitSeconds = Math.max(1, Math.floor(settings.OTP_RESEND_COOLDOWN_SECONDS - elapsed));
    return {
      error: `Please wait ${waitSeconds} seconds before requesting another OTP.`,
      statusCode: 429,
      resetRecord: null,
      user: null,
    };
  }

  const otpCode = generateSixDigitOtp();
  const verifier = createOtpVerifier(otpCode, resetRecord.id, user.id);
  const expiresAt = new Date(now.getTime() + settings.OTP_EXPIRE_SECONDS * 1000);

  await db.withTransaction(async (tx) => {
    await tx.execute(
      `UPDATE password_reset_otps
       SET otp_verifier = $1, expires_at = $2, attempts = 0, last_sent_at = $3
       WHERE id = $4`,
      [verifier, expiresAt.toISOString(), now.toISOString(), resetRecord.id],
    );

    await recordAuthEvent(
      {
        userId: user.id,
        emailAttempted: user.email,
        eventType: 'PASSWORD_RESET_OTP_RESENT',
        status: 'success',
        ipAddress,
        userAgent,
        createdAt: now,
      },
      tx,
    );

    await emailService.sendPasswordResetEmail({
      toEmail: user.email,
      userName: user.full_name,
      otpCode,
      expireSeconds: settings.OTP_EXPIRE_SECONDS,
    });
  });

  const updated = await db.queryOne('SELECT * FROM password_reset_otps WHERE id = $1', [resetRecord.id]);
  return { error: null, statusCode: 200, resetRecord: updated, user };
}

export async function verifyPasswordResetOtp({ resetId, otpCode, ipAddress, userAgent }) {
  const settings = getSettings();
  const db = getDb();
  const now = new Date();

  const resetRecord = await db.queryOne('SELECT * FROM password_reset_otps WHERE id = $1', [resetId]);
  if (!resetRecord) {
    return {
      error: 'Password reset session not found. Please request a new OTP.',
      statusCode: 404,
      resetToken: null,
    };
  }

  const user = await db.queryOne('SELECT * FROM users WHERE id = $1', [resetRecord.user_id]);
  if (!user || !toBool(user.is_active)) {
    return {
      error: 'User account is inactive or unavailable.',
      statusCode: 403,
      resetToken: null,
    };
  }

  if (toBool(resetRecord.is_consumed)) {
    return {
      error: 'This password reset session has already been completed.',
      statusCode: 409,
      resetToken: null,
    };
  }

  if (toBool(resetRecord.is_verified)) {
    return {
      error: 'This OTP has already been verified.',
      statusCode: 409,
      resetToken: null,
    };
  }

  if (Number(resetRecord.attempts) >= settings.OTP_MAX_ATTEMPTS) {
    await recordAuthEvent({
      userId: user.id,
      emailAttempted: user.email,
      eventType: 'PASSWORD_RESET_OTP_MAX_ATTEMPTS',
      status: 'failure',
      failureReason: 'Maximum OTP attempts exceeded',
      ipAddress,
      userAgent,
    });
    return {
      error: 'Maximum incorrect OTP attempts exceeded. Please resend a new OTP or restart.',
      statusCode: 429,
      resetToken: null,
    };
  }

  if (ensureUtc(resetRecord.expires_at) <= now) {
    await recordAuthEvent({
      userId: user.id,
      emailAttempted: user.email,
      eventType: 'PASSWORD_RESET_OTP_EXPIRED',
      status: 'failure',
      failureReason: 'Password reset OTP expired',
      ipAddress,
      userAgent,
    });
    return {
      error: 'This OTP has expired. Please request a new OTP.',
      statusCode: 410,
      resetToken: null,
    };
  }

  if (!verifyOtpVerifier(otpCode, resetRecord.id, user.id, resetRecord.otp_verifier)) {
    const newAttempts = Number(resetRecord.attempts) + 1;
    const remaining = Math.max(0, settings.OTP_MAX_ATTEMPTS - newAttempts);
    const event = remaining === 0 ? 'PASSWORD_RESET_OTP_MAX_ATTEMPTS' : 'PASSWORD_RESET_OTP_FAILED';
    const reason =
      remaining === 0
        ? 'Maximum incorrect OTP attempts reached'
        : `Incorrect OTP (${remaining} attempts left)`;

    await db.withTransaction(async (tx) => {
      await tx.execute('UPDATE password_reset_otps SET attempts = $1 WHERE id = $2', [
        newAttempts,
        resetRecord.id,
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
        error: 'Maximum incorrect OTP attempts exceeded. Please resend a new OTP.',
        statusCode: 429,
        resetToken: null,
      };
    }
    return {
      error: `Invalid OTP code. ${remaining} attempt(s) remaining.`,
      statusCode: 400,
      resetToken: null,
    };
  }

  const rawResetToken = generateOpaqueToken('', 32);
  const resetTokenHash = hmacDigest(rawResetToken, 'password-reset');
  const newExpiresAt = new Date(now.getTime() + settings.PENDING_TX_EXPIRE_SECONDS * 1000);

  await db.withTransaction(async (tx) => {
    await tx.execute(
      `UPDATE password_reset_otps
       SET reset_token_hash = $1, is_verified = $2, expires_at = $3
       WHERE id = $4`,
      [resetTokenHash, sqlBool(true), newExpiresAt.toISOString(), resetRecord.id],
    );
    await recordAuthEvent(
      {
        userId: user.id,
        emailAttempted: user.email,
        eventType: 'PASSWORD_RESET_OTP_VERIFIED',
        status: 'success',
        ipAddress,
        userAgent,
        createdAt: now,
      },
      tx,
    );
  });

  return { error: null, statusCode: 200, resetToken: rawResetToken };
}

export async function completePasswordReset({
  resetId,
  resetToken,
  newPassword,
  confirmPassword,
  ipAddress,
  userAgent,
}) {
  const db = getDb();
  const now = new Date();

  if (newPassword !== confirmPassword) {
    return { error: 'New passwords do not match.', statusCode: 400 };
  }

  const pwCheck = validatePasswordStrength(newPassword);
  if (!pwCheck.valid) {
    return { error: pwCheck.error, statusCode: 400 };
  }

  const resetRecord = await db.queryOne('SELECT * FROM password_reset_otps WHERE id = $1', [resetId]);
  if (!resetRecord) {
    return { error: 'Password reset session not found.', statusCode: 404 };
  }

  const user = await db.queryOne('SELECT * FROM users WHERE id = $1', [resetRecord.user_id]);
  if (!user || !toBool(user.is_active)) {
    return { error: 'User account is inactive or unavailable.', statusCode: 403 };
  }

  if (toBool(resetRecord.is_consumed)) {
    return { error: 'This password reset link/session has already been used.', statusCode: 409 };
  }

  if (!toBool(resetRecord.is_verified) || !resetRecord.reset_token_hash) {
    return {
      error: 'Please verify your email OTP before setting a new password.',
      statusCode: 400,
    };
  }

  if (ensureUtc(resetRecord.expires_at) <= now) {
    return { error: 'Password reset session has expired. Please start again.', statusCode: 410 };
  }

  const candidateHash = hmacDigest(resetToken, 'password-reset');
  if (!safeEqualStrings(candidateHash, resetRecord.reset_token_hash)) {
    await recordAuthEvent({
      userId: user.id,
      emailAttempted: user.email,
      eventType: 'PASSWORD_RESET_FAILED',
      status: 'failure',
      failureReason: 'Invalid reset token',
      ipAddress,
      userAgent,
    });
    return { error: 'Invalid password reset authorization token.', statusCode: 401 };
  }

  const newHash = await hashPassword(newPassword);

  await db.withTransaction(async (tx) => {
    await tx.execute(
      'UPDATE users SET password_hash = $1, email_verified = $2 WHERE id = $3',
      [newHash, sqlBool(true), user.id],
    );
    await tx.execute('UPDATE password_reset_otps SET is_consumed = $1 WHERE id = $2', [
      sqlBool(true),
      resetRecord.id,
    ]);
    await tx.execute(
      'UPDATE user_sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL',
      [now.toISOString(), user.id],
    );
    await recordAuthEvent(
      {
        userId: user.id,
        emailAttempted: user.email,
        eventType: 'PASSWORD_RESET_SUCCESS',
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
