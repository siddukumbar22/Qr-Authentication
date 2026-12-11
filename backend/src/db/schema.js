import { getDb } from './index.js';

const POSTGRES_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  mobile_number VARCHAR(24) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'user',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_users_email ON users (email);

CREATE TABLE IF NOT EXISTS qr_challenges (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  transaction_id VARCHAR(64) NOT NULL,
  challenge_hash VARCHAR(128) NOT NULL UNIQUE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS ix_qr_challenges_user_id ON qr_challenges (user_id);
CREATE INDEX IF NOT EXISTS ix_qr_challenges_transaction_id ON qr_challenges (transaction_id);
CREATE INDEX IF NOT EXISTS ix_qr_challenges_status ON qr_challenges (status);
CREATE INDEX IF NOT EXISTS ix_qr_challenges_expires_at ON qr_challenges (expires_at);
CREATE INDEX IF NOT EXISTS ix_qr_challenges_tx_status ON qr_challenges (transaction_id, status);

CREATE TABLE IF NOT EXISTS otp_verifications (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge_id VARCHAR(36) NOT NULL REFERENCES qr_challenges(id) ON DELETE CASCADE,
  otp_verifier VARCHAR(255) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL,
  last_sent_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_otp_verifications_user_id ON otp_verifications (user_id);
CREATE INDEX IF NOT EXISTS ix_otp_verifications_challenge_id ON otp_verifications (challenge_id);
CREATE INDEX IF NOT EXISTS ix_otp_verifications_expires_at ON otp_verifications (expires_at);

CREATE TABLE IF NOT EXISTS user_sessions (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_hash VARCHAR(128) NOT NULL UNIQUE,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(512) NULL,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS ix_user_sessions_user_id ON user_sessions (user_id);
CREATE INDEX IF NOT EXISTS ix_user_sessions_expires_at ON user_sessions (expires_at);

CREATE TABLE IF NOT EXISTS authentication_logs (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NULL REFERENCES users(id) ON DELETE SET NULL,
  email_attempted VARCHAR(255) NULL,
  event_type VARCHAR(64) NOT NULL,
  status VARCHAR(20) NOT NULL,
  failure_reason TEXT NULL,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(512) NULL,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_authentication_logs_user_id ON authentication_logs (user_id);
CREATE INDEX IF NOT EXISTS ix_authentication_logs_email_attempted ON authentication_logs (email_attempted);
CREATE INDEX IF NOT EXISTS ix_authentication_logs_event_type ON authentication_logs (event_type);
CREATE INDEX IF NOT EXISTS ix_authentication_logs_status ON authentication_logs (status);
CREATE INDEX IF NOT EXISTS ix_authentication_logs_created_at ON authentication_logs (created_at);
CREATE INDEX IF NOT EXISTS ix_auth_logs_user_created ON authentication_logs (user_id, created_at);

CREATE TABLE IF NOT EXISTS password_reset_otps (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  otp_verifier VARCHAR(255) NOT NULL,
  reset_token_hash VARCHAR(128) NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_consumed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL,
  last_sent_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_password_reset_otps_user_id ON password_reset_otps (user_id);
CREATE INDEX IF NOT EXISTS ix_password_reset_otps_expires_at ON password_reset_otps (expires_at);
`;

const SQLITE_SCHEMA_SQL = POSTGRES_SCHEMA_SQL.replace(/TIMESTAMPTZ/g, 'DATETIME');

export async function ensureSchema() {
  const db = getDb();
  const ddl = db.dialect === 'sqlite' ? SQLITE_SCHEMA_SQL : POSTGRES_SCHEMA_SQL;
  await db.execDDL(ddl);
}

export async function dropAllTables() {
  const db = getDb();
  await db.execDDL(`
    DROP TABLE IF EXISTS password_reset_otps;
    DROP TABLE IF EXISTS authentication_logs;
    DROP TABLE IF EXISTS user_sessions;
    DROP TABLE IF EXISTS otp_verifications;
    DROP TABLE IF EXISTS qr_challenges;
    DROP TABLE IF EXISTS users;
  `);
}
