import { getSettings } from '../config/env.js';
import { getDb } from '../db/index.js';
import { rateLimiter } from '../security/rateLimit.js';
import { hashSessionToken, safeEqualStrings, verifyPendingTransaction } from '../security/tokens.js';
import { ensureUtc, extractClientIp, toBool } from '../utils/sanitization.js';

export function checkRateLimit(action, maxRequests, windowSeconds) {
  return (req, res, next) => {
    const settings = getSettings();
    if (!settings.RATE_LIMIT_ENABLED) {
      return next();
    }
    const ip = extractClientIp(req);
    const { allowed, retryAfter } = rateLimiter.check(`${action}:${ip}`, maxRequests, windowSeconds);
    if (!allowed) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        detail: `Too many requests. Please try again in ${retryAfter} seconds.`,
      });
    }
    return next();
  };
}

export async function getPendingTransaction(req, res, next) {
  try {
    const cookieToken = req.cookies?.pending_auth_tx;
    const headerToken = req.headers['x-pending-transaction'];
    const token = cookieToken || (typeof headerToken === 'string' ? headerToken : null);

    if (!token) {
      return res.status(401).json({
        detail: 'Pending login transaction not found or expired. Please log in again.',
      });
    }

    const payload = verifyPendingTransaction(token);
    if (!payload) {
      return res.status(401).json({
        detail: 'Pending login transaction is invalid or has expired. Please log in again.',
      });
    }

    const db = getDb();
    const user = await db.queryOne('SELECT * FROM users WHERE id = $1', [payload.user_id]);
    if (!user || !toBool(user.is_active)) {
      return res.status(403).json({
        detail: 'User account is inactive or unavailable.',
      });
    }

    req.pendingTx = { user, payload };
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function getCurrentSessionAndUser(req, res, next) {
  try {
    const sessionId = req.cookies?.session_id;
    const csrfCookie = req.cookies?.csrf_token;
    const csrfHeader = req.headers['x-csrf-token'];

    if (!sessionId) {
      return res.status(401).json({ detail: 'Authentication required.' });
    }

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
      const headerVal = typeof csrfHeader === 'string' ? csrfHeader : '';
      if (!csrfCookie || !headerVal || !safeEqualStrings(csrfCookie, headerVal)) {
        return res.status(403).json({ detail: 'Invalid or missing CSRF token.' });
      }
    }

    const db = getDb();
    const sessionHash = hashSessionToken(sessionId);
    const session = await db.queryOne('SELECT * FROM user_sessions WHERE session_hash = $1', [sessionHash]);
    const now = new Date();

    if (!session || session.revoked_at !== null || ensureUtc(session.expires_at) <= now) {
      return res.status(401).json({
        detail: 'Session is invalid, expired, or has been logged out.',
      });
    }

    const user = await db.queryOne('SELECT * FROM users WHERE id = $1', [session.user_id]);
    if (!user || !toBool(user.is_active)) {
      return res.status(403).json({ detail: 'Account is inactive.' });
    }

    req.authSession = session;
    req.currentUser = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireAdmin(req, res, next) {
  if (!req.currentUser || req.currentUser.role !== 'admin') {
    return res.status(403).json({ detail: 'Administrator access required.' });
  }
  return next();
}
