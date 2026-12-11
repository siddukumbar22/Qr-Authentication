import express from 'express';
import { z } from 'zod';
import { getDb, sqlBool } from '../db/index.js';
import { getCurrentSessionAndUser, requireAdmin } from '../middleware/auth.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import {
  getDashboardStats,
  getSecurityMonitoring,
  listAuthLogsPaginated,
  listOtpRecordsPaginated,
  listQrChallengesPaginated,
  listUsersPaginated,
} from '../services/adminService.js';
import { recordAuthEvent } from '../services/auditService.js';
import { extractClientIp, extractUserAgent, toBool, toIsoUtc } from '../utils/sanitization.js';

const router = express.Router();

router.use(getCurrentSessionAndUser, requireAdmin);

const usersQuerySchema = z.object({
  search: z.string().optional(),
  status_filter: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(50).default(10),
});

const statusUpdateSchema = z.object({
  is_active: z.boolean(),
});

const logsQuerySchema = z.object({
  search: z.string().optional(),
  status_filter: z.string().optional(),
  event_type: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(15),
});

const qrQuerySchema = z.object({
  status_filter: z.string().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(15),
});

const otpQuerySchema = z.object({
  search: z.string().optional(),
  is_verified: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => (val === undefined ? null : val === 'true')),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(15),
});

router.get('/dashboard', async (_req, res, next) => {
  try {
    const stats = await getDashboardStats();
    return res.status(200).json(stats);
  } catch (err) {
    return next(err);
  }
});

router.get('/users', validateQuery(usersQuerySchema), async (req, res, next) => {
  try {
    const q = req.validatedQuery;
    const data = await listUsersPaginated({
      search: q.search,
      statusFilter: q.status_filter,
      page: q.page,
      pageSize: q.page_size,
    });
    return res.status(200).json(data);
  } catch (err) {
    return next(err);
  }
});

router.put('/users/:user_id/status', validateBody(statusUpdateSchema), async (req, res, next) => {
  try {
    const db = getDb();
    const userId = req.params.user_id;
    const { is_active: isActive } = req.validatedBody;

    const target = await db.queryOne('SELECT * FROM users WHERE id = $1', [userId]);
    if (!target) {
      return res.status(404).json({ detail: 'User not found.' });
    }
    if (target.id === req.currentUser.id && !isActive) {
      return res
        .status(400)
        .json({ detail: 'You cannot deactivate your own admin account.' });
    }

    await db.withTransaction(async (tx) => {
      await tx.execute('UPDATE users SET is_active = $1 WHERE id = $2', [
        sqlBool(isActive),
        target.id,
      ]);
      await recordAuthEvent(
        {
          userId: target.id,
          emailAttempted: target.email,
          eventType: isActive ? 'ADMIN_USER_ACTIVATED' : 'ADMIN_USER_DEACTIVATED',
          status: 'success',
          ipAddress: extractClientIp(req),
          userAgent: extractUserAgent(req),
        },
        tx,
      );
    });

    const refreshed = await db.queryOne('SELECT * FROM users WHERE id = $1', [target.id]);
    return res.status(200).json({
      id: refreshed.id,
      full_name: refreshed.full_name,
      email: refreshed.email,
      mobile_number: refreshed.mobile_number,
      role: refreshed.role,
      is_active: toBool(refreshed.is_active),
      email_verified: toBool(refreshed.email_verified),
      created_at: toIsoUtc(refreshed.created_at),
      last_login_at: null,
      failed_attempts: 0,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/logs', validateQuery(logsQuerySchema), async (req, res, next) => {
  try {
    const q = req.validatedQuery;
    const data = await listAuthLogsPaginated({
      search: q.search,
      statusFilter: q.status_filter,
      eventType: q.event_type,
      page: q.page,
      pageSize: q.page_size,
    });
    return res.status(200).json(data);
  } catch (err) {
    return next(err);
  }
});

router.get('/qr-challenges', validateQuery(qrQuerySchema), async (req, res, next) => {
  try {
    const q = req.validatedQuery;
    const data = await listQrChallengesPaginated({
      statusFilter: q.status_filter,
      search: q.search,
      page: q.page,
      pageSize: q.page_size,
    });
    return res.status(200).json(data);
  } catch (err) {
    return next(err);
  }
});

router.get('/otp-records', validateQuery(otpQuerySchema), async (req, res, next) => {
  try {
    const q = req.validatedQuery;
    const data = await listOtpRecordsPaginated({
      search: q.search,
      verifiedFilter: q.is_verified,
      page: q.page,
      pageSize: q.page_size,
    });
    return res.status(200).json(data);
  } catch (err) {
    return next(err);
  }
});

router.get('/security-monitoring', async (_req, res, next) => {
  try {
    const data = await getSecurityMonitoring();
    return res.status(200).json(data);
  } catch (err) {
    return next(err);
  }
});

export default router;
