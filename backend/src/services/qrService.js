import QRCode from 'qrcode';
import { getSettings } from '../config/env.js';
import { getDb } from '../db/index.js';
import { generateOpaqueToken, hashQrChallenge, newUuid } from '../security/tokens.js';
import { ensureUtc, toBool } from '../utils/sanitization.js';
import { recordAuthEvent } from './auditService.js';

export const qrService = {
  async renderQrPngBase64(payload) {
    return QRCode.toDataURL(payload, {
      errorCorrectionLevel: 'M',
      margin: 3,
      width: 280,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });
  },
};

export async function createQrChallenge({ user, transactionId, ipAddress, userAgent }) {
  const settings = getSettings();
  const db = getDb();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + settings.QR_EXPIRE_SECONDS * 1000);

  const challengeId = newUuid();
  const rawChallengeToken = generateOpaqueToken('qra_', 32);
  const challengeHash = hashQrChallenge(rawChallengeToken);

  await db.withTransaction(async (tx) => {
    await tx.execute(
      `UPDATE qr_challenges
       SET status = 'cancelled'
       WHERE transaction_id = $1 AND user_id = $2 AND status = 'pending'`,
      [transactionId, user.id],
    );

    await tx.execute(
      `INSERT INTO qr_challenges
        (id, user_id, transaction_id, challenge_hash, status, created_at, expires_at, consumed_at)
       VALUES ($1, $2, $3, $4, 'pending', $5, $6, NULL)`,
      [challengeId, user.id, transactionId, challengeHash, now.toISOString(), expiresAt.toISOString()],
    );

    await recordAuthEvent(
      {
        userId: user.id,
        emailAttempted: user.email,
        eventType: 'QR_GENERATED',
        status: 'success',
        ipAddress,
        userAgent,
        createdAt: now,
      },
      tx,
    );
  });

  const challenge = await db.queryOne('SELECT * FROM qr_challenges WHERE id = $1', [challengeId]);
  const qrImageBase64 = await qrService.renderQrPngBase64(rawChallengeToken);

  return { challenge, qrImageBase64, rawChallengeToken };
}

export async function validateAndConsumeQrChallenge({ challengeToken, ipAddress, userAgent }) {
  const db = getDb();
  const token = String(challengeToken ?? '').trim();

  if (!token.startsWith('qra_') || token.length < 24) {
    await recordAuthEvent({
      eventType: 'QR_SCAN_FAILED',
      status: 'failure',
      failureReason: 'Invalid QR challenge format',
      ipAddress,
      userAgent,
    });
    return {
      error: 'Invalid QR code. Please scan a valid authentication QR code.',
      statusCode: 400,
      challenge: null,
    };
  }

  const challengeHash = hashQrChallenge(token);
  const challenge = await db.queryOne('SELECT * FROM qr_challenges WHERE challenge_hash = $1', [challengeHash]);

  if (!challenge) {
    await recordAuthEvent({
      eventType: 'QR_SCAN_FAILED',
      status: 'failure',
      failureReason: 'Unknown QR challenge reference',
      ipAddress,
      userAgent,
    });
    return {
      error: 'Invalid or unrecognized QR challenge.',
      statusCode: 404,
      challenge: null,
    };
  }

  const user = await db.queryOne('SELECT * FROM users WHERE id = $1', [challenge.user_id]);
  if (!user || !toBool(user.is_active)) {
    await recordAuthEvent({
      userId: challenge.user_id,
      eventType: 'QR_SCAN_FAILED',
      status: 'failure',
      failureReason: 'User account inactive or missing',
      ipAddress,
      userAgent,
    });
    return {
      error: 'Account is inactive or unavailable.',
      statusCode: 403,
      challenge: null,
    };
  }

  const now = new Date();
  const expiresAt = ensureUtc(challenge.expires_at);

  if (challenge.status === 'verified' || challenge.status === 'consumed') {
    await recordAuthEvent({
      userId: challenge.user_id,
      emailAttempted: user.email,
      eventType: 'QR_REPLAY_BLOCKED',
      status: 'failure',
      failureReason: 'QR challenge already used',
      ipAddress,
      userAgent,
    });
    return {
      error: 'This QR code has already been used. Please initiate a new login.',
      statusCode: 409,
      challenge: null,
    };
  }

  if (challenge.status === 'cancelled') {
    await recordAuthEvent({
      userId: challenge.user_id,
      emailAttempted: user.email,
      eventType: 'QR_SCAN_FAILED',
      status: 'failure',
      failureReason: 'QR challenge superseded or cancelled',
      ipAddress,
      userAgent,
    });
    return {
      error: 'This QR code is no longer active. Please scan the latest QR code.',
      statusCode: 410,
      challenge: null,
    };
  }

  if (challenge.status === 'expired' || expiresAt <= now) {
    if (challenge.status !== 'expired') {
      await db.execute("UPDATE qr_challenges SET status = 'expired' WHERE id = $1", [challenge.id]);
    }
    await recordAuthEvent({
      userId: challenge.user_id,
      emailAttempted: user.email,
      eventType: 'QR_EXPIRED',
      status: 'failure',
      failureReason: 'QR challenge expired before scan',
      ipAddress,
      userAgent,
    });
    return {
      error: 'This QR code has expired. Please generate a new QR code on the login screen.',
      statusCode: 410,
      challenge: null,
    };
  }

  // Atomic single-use transition from pending -> verified
  const updated = await db.withTransaction(async (tx) => {
    const res = await tx.execute(
      `UPDATE qr_challenges
       SET status = 'verified', consumed_at = $1
       WHERE id = $2 AND status = 'pending'`,
      [now.toISOString(), challenge.id],
    );
    if (res.rowCount !== 1) {
      return false;
    }
    await recordAuthEvent(
      {
        userId: user.id,
        emailAttempted: user.email,
        eventType: 'QR_VERIFIED',
        status: 'success',
        ipAddress,
        userAgent,
        createdAt: now,
      },
      tx,
    );
    return true;
  });

  if (!updated) {
    await recordAuthEvent({
      userId: challenge.user_id,
      emailAttempted: user.email,
      eventType: 'QR_REPLAY_BLOCKED',
      status: 'failure',
      failureReason: 'Concurrent QR replay rejected',
      ipAddress,
      userAgent,
    });
    return {
      error: 'This QR code has already been used.',
      statusCode: 409,
      challenge: null,
    };
  }

  const freshChallenge = await db.queryOne('SELECT * FROM qr_challenges WHERE id = $1', [challenge.id]);
  return { error: null, statusCode: 200, challenge: freshChallenge };
}
