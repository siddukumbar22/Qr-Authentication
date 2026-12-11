import { getSettings } from '../config/env.js';
import { closeDb, getDb, sqlBool } from '../db/index.js';
import { ensureSchema } from '../db/schema.js';
import { hashPassword, validatePasswordStrength } from '../security/passwords.js';
import { newUuid } from '../security/tokens.js';
import {
  normalizeEmail,
  sanitizeText,
  validateAndNormalizePhone,
} from '../utils/sanitization.js';

async function seedAdmin() {
  getSettings();

  const email = (process.env.ADMIN_SEED_EMAIL || '').trim();
  const password = (process.env.ADMIN_SEED_PASSWORD || '').trim();
  const fullName = (process.env.ADMIN_SEED_NAME || 'System Administrator').trim();
  const mobile = (process.env.ADMIN_SEED_MOBILE || '+10000000000').trim();

  if (!email || !password) {
    console.error(
      'Error: Set ADMIN_SEED_EMAIL and ADMIN_SEED_PASSWORD environment variables before running seed.',
    );
    process.exit(1);
  }

  const pwCheck = validatePasswordStrength(password);
  if (!pwCheck.valid) {
    console.error(`Error: ADMIN_SEED_PASSWORD does not meet strength policy: ${pwCheck.error}`);
    process.exit(1);
  }

  const phoneCheck = validateAndNormalizePhone(mobile);
  if (!phoneCheck.valid) {
    console.error(`Error: ${phoneCheck.value}`);
    process.exit(1);
  }

  await ensureSchema();
  const db = getDb();

  try {
    const cleanEmail = normalizeEmail(email);
    const existing = await db.queryOne('SELECT * FROM users WHERE email = $1', [cleanEmail]);
    if (existing) {
      await db.execute(
        "UPDATE users SET role = 'admin', is_active = $1, email_verified = $2 WHERE id = $3",
        [sqlBool(true), sqlBool(true), existing.id],
      );
      console.info(`Promoted existing user ${cleanEmail} to admin.`);
      return;
    }

    const passwordHash = await hashPassword(password);
    await db.execute(
      `INSERT INTO users
        (id, full_name, email, mobile_number, password_hash, role, is_active, email_verified, created_at)
       VALUES ($1, $2, $3, $4, $5, 'admin', $6, $7, $8)`,
      [
        newUuid(),
        sanitizeText(fullName, 120),
        cleanEmail,
        phoneCheck.value,
        passwordHash,
        sqlBool(true),
        sqlBool(true),
        new Date().toISOString(),
      ],
    );
    console.info(`Created administrator account for ${cleanEmail}.`);
  } finally {
    await closeDb();
  }
}

seedAdmin().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
