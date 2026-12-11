import { getDb } from '../db/index.js';
import { newUuid } from '../security/tokens.js';

export async function recordAuthEvent(
  {
    eventType,
    status,
    userId = null,
    emailAttempted = null,
    failureReason = null,
    ipAddress = null,
    userAgent = null,
    createdAt = new Date(),
  },
  dbClient = null,
) {
  const executor = dbClient || getDb();
  const id = newUuid();
  const cleanEmail = emailAttempted ? String(emailAttempted).toLowerCase().slice(0, 255) : null;
  const cleanEvent = String(eventType).slice(0, 64);
  const cleanStatus = String(status).slice(0, 20);
  const cleanReason = failureReason ? String(failureReason).slice(0, 500) : null;
  const cleanIp = ipAddress ? String(ipAddress).slice(0, 64) : null;
  const cleanUa = userAgent ? String(userAgent).slice(0, 500) : null;
  const createdIso = createdAt instanceof Date ? createdAt.toISOString() : new Date(createdAt).toISOString();

  await executor.execute(
    `INSERT INTO authentication_logs
      (id, user_id, email_attempted, event_type, status, failure_reason, ip_address, user_agent, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, userId, cleanEmail, cleanEvent, cleanStatus, cleanReason, cleanIp, cleanUa, createdIso],
  );
  return id;
}
