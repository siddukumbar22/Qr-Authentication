import express from 'express';
import { z } from 'zod';
import { getDb, sqlDateCmp } from '../db/index.js';
import { getCurrentSessionAndUser } from '../middleware/auth.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import {
  hashPassword,
  validatePasswordStrength,
  verifyPassword,
} from '../security/passwords.js';
import { recordAuthEvent } from '../services/auditService.js';
import {
  ensureUtc,
  extractClientIp,
  extractUserAgent,
  sanitizeText,
  toBool,
  toIsoUtc,
  validateAndNormalizePhone,
} from '../utils/sanitization.js';

const router = express.Router();

const updateProfileSchema = z.object({
  full_name: z.string().min(2).max(120),
  mobile_number: z.string().min(7).max(24),
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1).max(128),
  new_password: z.string().min(8).max(128),
  confirm_password: z.string().min(8).max(128),
});

const loginHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(50).default(10),
  status_filter: z.string().optional(),
});

async function buildUserProfile(user) {
  const db = getDb();
  const nowIso = new Date().toISOString();

  const lastLoginRow = await db.queryOne(
    "SELECT MAX(created_at) AS last_login FROM authentication_logs WHERE user_id = $1 AND event_type = 'LOGIN_SUCCESS'",
    [user.id],
  );
  const successRow = await db.queryOne(
    "SELECT COUNT(*) AS cnt FROM authentication_logs WHERE user_id = $1 AND event_type = 'LOGIN_SUCCESS'",
    [user.id],
  );
  const failedRow = await db.queryOne(
    `SELECT COUNT(*) AS cnt FROM authentication_logs
     WHERE user_id = $1
       AND status = 'failure'
       AND event_type IN ('LOGIN_FAILED', 'OTP_FAILED', 'QR_EXPIRED', 'QR_REPLAY_BLOCKED')`,
    [user.id],
  );
  const activeSessionsRow = await db.queryOne(
    `SELECT COUNT(*) AS cnt FROM user_sessions
     WHERE user_id = $1 AND revoked_at IS NULL AND ${sqlDateCmp('expires_at', '>', 2)}`,
    [user.id, nowIso],
  );

  const successfulLogins = Number(successRow?.cnt ?? 0);
  const failedAttempts = Number(failedRow?.cnt ?? 0);

  return {
    id: user.id,
    full_name: user.full_name,
    email: user.email,
    mobile_number: user.mobile_number,
    role: user.role,
    is_active: toBool(user.is_active),
    email_verified: toBool(user.email_verified),
    created_at: toIsoUtc(user.created_at),
    last_successful_login: lastLoginRow?.last_login ? toIsoUtc(lastLoginRow.last_login) : null,
    total_login_attempts: successfulLogins + failedAttempts,
    successful_logins: successfulLogins,
    failed_login_attempts: failedAttempts,
    active_sessions_count: Number(activeSessionsRow?.cnt ?? 0),
  };
}

router.use(getCurrentSessionAndUser);

router.get('/profile', async (req, res, next) => {
  try {
    const profile = await buildUserProfile(req.currentUser);
    return res.status(200).json(profile);
  } catch (err) {
    return next(err);
  }
});

router.put('/profile', validateBody(updateProfileSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const body = req.validatedBody;
    const cleanName = sanitizeText(body.full_name, 120);
    if (cleanName.length < 2) {
      return res.status(400).json({ detail: 'Full name must be at least 2 characters.' });
    }

    const phoneCheck = validateAndNormalizePhone(body.mobile_number);
    if (!phoneCheck.valid) {
      return res.status(400).json({ detail: phoneCheck.value });
    }

    await db.withTransaction(async (tx) => {
      await tx.execute('UPDATE users SET full_name = $1, mobile_number = $2 WHERE id = $3', [
        cleanName,
        phoneCheck.value,
        req.currentUser.id,
      ]);
      await recordAuthEvent(
        {
          userId: req.currentUser.id,
          emailAttempted: req.currentUser.email,
          eventType: 'PROFILE_UPDATED',
          status: 'success',
          ipAddress: extractClientIp(req),
          userAgent: extractUserAgent(req),
        },
        tx,
      );
    });

    const refreshed = await db.queryOne('SELECT * FROM users WHERE id = $1', [req.currentUser.id]);
    const profile = await buildUserProfile(refreshed);
    return res.status(200).json(profile);
  } catch (err) {
    return next(err);
  }
});

router.put('/password', validateBody(changePasswordSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const body = req.validatedBody;

    if (body.new_password !== body.confirm_password) {
      return res.status(400).json({ detail: 'New passwords do not match.' });
    }
    const ok = await verifyPassword(body.current_password, req.currentUser.password_hash);
    if (!ok) {
      return res.status(400).json({ detail: 'Current password is incorrect.' });
    }

    const pwCheck = validatePasswordStrength(body.new_password);
    if (!pwCheck.valid) {
      return res.status(400).json({ detail: pwCheck.error });
    }

    const newHash = await hashPassword(body.new_password);
    await db.withTransaction(async (tx) => {
      await tx.execute('UPDATE users SET password_hash = $1 WHERE id = $2', [
        newHash,
        req.currentUser.id,
      ]);
      await recordAuthEvent(
        {
          userId: req.currentUser.id,
          emailAttempted: req.currentUser.email,
          eventType: 'PASSWORD_CHANGED',
          status: 'success',
          ipAddress: extractClientIp(req),
          userAgent: extractUserAgent(req),
        },
        tx,
      );
    });

    return res.status(200).json({ message: 'Password updated successfully.' });
  } catch (err) {
    return next(err);
  }
});

router.get('/login-history', validateQuery(loginHistoryQuerySchema), async (req, res, next) => {
  try {
    const db = getDb();
    const { page, page_size: pageSize, status_filter: statusFilter } = req.validatedQuery;

    const params = [req.currentUser.id];
    let filterSql = '';
    if (statusFilter === 'success' || statusFilter === 'failure') {
      params.push(statusFilter);
      filterSql = ` AND status = $${params.length}`;
    }

    const totalRow = await db.queryOne(
      `SELECT COUNT(*) AS cnt FROM authentication_logs WHERE user_id = $1${filterSql}`,
      params,
    );
    const total = Number(totalRow?.cnt ?? 0);

    const offset = (page - 1) * pageSize;
    const rows = await db.query(
      `SELECT * FROM authentication_logs
       WHERE user_id = $1${filterSql}
       ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset],
    );

    const items = rows.map((r) => ({
      id: r.id,
      event_type: r.event_type,
      status: r.status,
      failure_reason: r.failure_reason ?? null,
      ip_address: r.ip_address ?? null,
      user_agent: r.user_agent ?? null,
      created_at: toIsoUtc(r.created_at),
    }));

    return res.status(200).json({ items, total, page, page_size: pageSize });
  } catch (err) {
    return next(err);
  }
});

router.get('/devices', async (req, res, next) => {
  try {
    const db = getDb();
    const now = new Date();
    const sessions = await db.query(
      `SELECT * FROM user_sessions
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [req.currentUser.id],
    );

    const items = sessions.map((s) => ({
      id: s.id,
      ip_address: s.ip_address ?? null,
      user_agent: s.user_agent ?? null,
      created_at: toIsoUtc(s.created_at),
      expires_at: toIsoUtc(s.expires_at),
      revoked_at: s.revoked_at ? toIsoUtc(s.revoked_at) : null,
      is_current: s.id === req.authSession.id,
      is_active: s.revoked_at === null && ensureUtc(s.expires_at) > now,
    }));

    return res.status(200).json({ sessions: items });
  } catch (err) {
    return next(err);
  }
});

router.delete('/devices/:target_session_id', async (req, res, next) => {
  try {
    const db = getDb();
    const targetId = req.params.target_session_id;
    const target = await db.queryOne(
      'SELECT * FROM user_sessions WHERE id = $1 AND user_id = $2',
      [targetId, req.currentUser.id],
    );
    if (!target) {
      return res.status(404).json({ detail: 'Session not found.' });
    }

    if (target.revoked_at === null) {
      const now = new Date();
      await db.withTransaction(async (tx) => {
        await tx.execute('UPDATE user_sessions SET revoked_at = $1 WHERE id = $2', [
          now.toISOString(),
          target.id,
        ]);
        await recordAuthEvent(
          {
            userId: req.currentUser.id,
            emailAttempted: req.currentUser.email,
            eventType: 'SESSION_REVOKED',
            status: 'success',
            ipAddress: extractClientIp(req),
            userAgent: extractUserAgent(req),
            createdAt: now,
          },
          tx,
        );
      });
    }

    return res.status(200).json({ message: 'Device session revoked.' });
  } catch (err) {
    return next(err);
  }
});

export default router;
