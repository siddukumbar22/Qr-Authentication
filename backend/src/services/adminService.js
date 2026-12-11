import { getDb, sqlBool, sqlDateCmp } from '../db/index.js';
import { ensureUtc, toBool, toIsoUtc } from '../utils/sanitization.js';

export async function getDashboardStats() {
  const db = getDb();
  const now = new Date();
  const last24h = new Date(now.getTime() - 24 * 3600 * 1000);
  const nowIso = now.toISOString();
  const last24hIso = last24h.toISOString();

  const totalUsersRow = await db.queryOne('SELECT COUNT(*) AS cnt FROM users');
  const activeUsersRow = await db.queryOne('SELECT COUNT(*) AS cnt FROM users WHERE is_active = $1', [
    sqlBool(true),
  ]);
  const successLoginsRow = await db.queryOne(
    "SELECT COUNT(*) AS cnt FROM authentication_logs WHERE event_type = 'LOGIN_SUCCESS' AND status = 'success'",
  );
  const failedAttemptsRow = await db.queryOne(
    "SELECT COUNT(*) AS cnt FROM authentication_logs WHERE status = 'failure'",
  );
  const expiredQrRow = await db.queryOne(
    `SELECT COUNT(*) AS cnt FROM qr_challenges
     WHERE status = 'expired' OR (status = 'pending' AND ${sqlDateCmp('expires_at', '<', 1)})`,
    [nowIso],
  );
  const activeSessionsRow = await db.queryOne(
    `SELECT COUNT(*) AS cnt FROM user_sessions
     WHERE revoked_at IS NULL AND ${sqlDateCmp('expires_at', '>', 1)}`,
    [nowIso],
  );
  const recentAlertsRow = await db.queryOne(
    `SELECT COUNT(*) AS cnt FROM authentication_logs
     WHERE status = 'failure'
       AND ${sqlDateCmp('created_at', '>=', 1)}
       AND event_type IN ('QR_REPLAY_BLOCKED', 'OTP_MAX_ATTEMPTS', 'OTP_REUSE_BLOCKED', 'ADMIN_LOGIN_DENIED', 'LOGIN_FAILED')`,
    [last24hIso],
  );

  return {
    total_registered_users: Number(totalUsersRow?.cnt ?? 0),
    active_users: Number(activeUsersRow?.cnt ?? 0),
    successful_logins: Number(successLoginsRow?.cnt ?? 0),
    failed_login_attempts: Number(failedAttemptsRow?.cnt ?? 0),
    expired_qr_challenges: Number(expiredQrRow?.cnt ?? 0),
    active_sessions: Number(activeSessionsRow?.cnt ?? 0),
    recent_security_alerts: Number(recentAlertsRow?.cnt ?? 0),
  };
}

export async function listUsersPaginated({
  search = null,
  statusFilter = null,
  page = 1,
  pageSize = 10,
}) {
  const db = getDb();
  const conditions = [];
  const params = [];

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(
      `(LOWER(full_name) LIKE LOWER($${idx}) OR LOWER(email) LIKE LOWER($${idx}) OR LOWER(mobile_number) LIKE LOWER($${idx}))`,
    );
  }

  if (statusFilter === 'active') {
    params.push(sqlBool(true));
    conditions.push(`is_active = $${params.length}`);
  } else if (statusFilter === 'inactive') {
    params.push(sqlBool(false));
    conditions.push(`is_active = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = await db.queryOne(`SELECT COUNT(*) AS cnt FROM users ${whereClause}`, params);
  const total = Number(totalRow?.cnt ?? 0);

  const offset = (page - 1) * pageSize;
  const rows = await db.query(
    `SELECT * FROM users ${whereClause} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, offset],
  );

  const items = [];
  for (const u of rows) {
    const lastLoginRow = await db.queryOne(
      "SELECT MAX(created_at) AS last_login FROM authentication_logs WHERE user_id = $1 AND event_type = 'LOGIN_SUCCESS'",
      [u.id],
    );
    const failedRow = await db.queryOne(
      "SELECT COUNT(*) AS cnt FROM authentication_logs WHERE user_id = $1 AND status = 'failure'",
      [u.id],
    );
    items.push({
      id: u.id,
      full_name: u.full_name,
      email: u.email,
      mobile_number: u.mobile_number,
      role: u.role,
      is_active: toBool(u.is_active),
      email_verified: toBool(u.email_verified),
      created_at: toIsoUtc(u.created_at),
      last_login_at: lastLoginRow?.last_login ? toIsoUtc(lastLoginRow.last_login) : null,
      failed_attempts: Number(failedRow?.cnt ?? 0),
    });
  }

  return { items, total, page, page_size: pageSize };
}

export async function listAuthLogsPaginated({
  search = null,
  statusFilter = null,
  eventType = null,
  page = 1,
  pageSize = 15,
}) {
  const db = getDb();
  const conditions = [];
  const params = [];

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(
      `(LOWER(COALESCE(l.email_attempted, '')) LIKE LOWER($${idx}) OR LOWER(COALESCE(l.user_id, '')) LIKE LOWER($${idx}) OR LOWER(COALESCE(l.ip_address, '')) LIKE LOWER($${idx}) OR LOWER(COALESCE(l.failure_reason, '')) LIKE LOWER($${idx}))`,
    );
  }
  if (statusFilter === 'success' || statusFilter === 'failure') {
    params.push(statusFilter);
    conditions.push(`l.status = $${params.length}`);
  }
  if (eventType && eventType.trim()) {
    params.push(eventType.trim());
    conditions.push(`l.event_type = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = await db.queryOne(
    `SELECT COUNT(*) AS cnt FROM authentication_logs l ${whereClause}`,
    params,
  );
  const total = Number(totalRow?.cnt ?? 0);

  const offset = (page - 1) * pageSize;
  const rows = await db.query(
    `SELECT l.*, u.email AS joined_user_email
     FROM authentication_logs l
     LEFT JOIN users u ON l.user_id = u.id
     ${whereClause}
     ORDER BY l.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, offset],
  );

  const items = rows.map((r) => ({
    id: r.id,
    user_id: r.user_id ?? null,
    user_email: r.joined_user_email || r.email_attempted || null,
    event_type: r.event_type,
    status: r.status,
    failure_reason: r.failure_reason ?? null,
    ip_address: r.ip_address ?? null,
    user_agent: r.user_agent ?? null,
    created_at: toIsoUtc(r.created_at),
  }));

  return { items, total, page, page_size: pageSize };
}

export async function listQrChallengesPaginated({
  statusFilter = null,
  search = null,
  page = 1,
  pageSize = 15,
}) {
  const db = getDb();
  const conditions = [];
  const params = [];

  if (statusFilter && statusFilter.trim()) {
    params.push(statusFilter.trim());
    conditions.push(`q.status = $${params.length}`);
  }
  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(`(LOWER(u.email) LIKE LOWER($${idx}) OR LOWER(q.id) LIKE LOWER($${idx}))`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = await db.queryOne(
    `SELECT COUNT(*) AS cnt
     FROM qr_challenges q
     JOIN users u ON q.user_id = u.id
     ${whereClause}`,
    params,
  );
  const total = Number(totalRow?.cnt ?? 0);

  const offset = (page - 1) * pageSize;
  const rows = await db.query(
    `SELECT q.*, u.email AS user_email
     FROM qr_challenges q
     JOIN users u ON q.user_id = u.id
     ${whereClause}
     ORDER BY q.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, offset],
  );

  const now = new Date();
  const items = rows.map((ch) => {
    const exp = ensureUtc(ch.expires_at);
    let effectiveStatus = ch.status;
    if (effectiveStatus === 'pending' && exp <= now) {
      effectiveStatus = 'expired';
    }
    return {
      id: ch.id,
      user_id: ch.user_id,
      user_email: ch.user_email,
      challenge_ref_prefix: `sha256:${String(ch.challenge_hash).slice(0, 10)}...`,
      status: effectiveStatus,
      created_at: toIsoUtc(ch.created_at),
      expires_at: toIsoUtc(ch.expires_at),
      consumed_at: ch.consumed_at ? toIsoUtc(ch.consumed_at) : null,
    };
  });

  return { items, total, page, page_size: pageSize };
}

export async function listOtpRecordsPaginated({
  search = null,
  verifiedFilter = null,
  page = 1,
  pageSize = 15,
}) {
  const db = getDb();
  const conditions = [];
  const params = [];

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const idx = params.length;
    conditions.push(`(LOWER(u.email) LIKE LOWER($${idx}) OR LOWER(o.challenge_id) LIKE LOWER($${idx}))`);
  }
  if (verifiedFilter !== null && verifiedFilter !== undefined) {
    params.push(sqlBool(verifiedFilter));
    conditions.push(`o.is_verified = $${params.length}`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const totalRow = await db.queryOne(
    `SELECT COUNT(*) AS cnt
     FROM otp_verifications o
     JOIN users u ON o.user_id = u.id
     ${whereClause}`,
    params,
  );
  const total = Number(totalRow?.cnt ?? 0);

  const offset = (page - 1) * pageSize;
  const rows = await db.query(
    `SELECT o.id, o.user_id, u.email AS user_email, o.challenge_id, o.attempts, o.is_verified, o.expires_at, o.created_at, o.last_sent_at
     FROM otp_verifications o
     JOIN users u ON o.user_id = u.id
     ${whereClause}
     ORDER BY o.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, offset],
  );

  const items = rows.map((otp) => ({
    id: otp.id,
    user_id: otp.user_id,
    user_email: otp.user_email,
    challenge_id: otp.challenge_id,
    attempts: Number(otp.attempts),
    is_verified: toBool(otp.is_verified),
    expires_at: toIsoUtc(otp.expires_at),
    created_at: toIsoUtc(otp.created_at),
    last_sent_at: toIsoUtc(otp.last_sent_at),
  }));

  return { items, total, page, page_size: pageSize };
}

export async function getSecurityMonitoring() {
  const db = getDb();
  const stats = await getDashboardStats();
  const last24hIso = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

  const ipRows = await db.query(
    `SELECT ip_address, COUNT(id) AS failures
     FROM authentication_logs
     WHERE status = 'failure' AND ${sqlDateCmp('created_at', '>=', 1)}
     GROUP BY ip_address
     ORDER BY failures DESC
     LIMIT 8`,
    [last24hIso],
  );

  const suspiciousIps = ipRows.map((row) => ({
    ip_address: row.ip_address || 'unknown',
    failure_count: Number(row.failures ?? 0),
  }));

  const recentLogs = await listAuthLogsPaginated({
    statusFilter: 'failure',
    page: 1,
    pageSize: 10,
  });

  return {
    stats,
    suspicious_ips: suspiciousIps,
    recent_failures: recentLogs.items,
  };
}
