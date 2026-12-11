import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const BACKEND_DIR = path.resolve(__dirname, '../..');

function loadEnvFiles() {
  const candidates = [
    path.join(BACKEND_DIR, '.env'),
    path.resolve(BACKEND_DIR, '..', '.env'),
  ];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, override: false });
    }
  }
}

function parseBool(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const norm = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(norm)) return true;
  if (['false', '0', 'no', 'off'].includes(norm)) return false;
  return fallback;
}

function parseIntVal(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number.parseInt(String(value), 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

let cachedSettings = null;

export function getSettings() {
  if (cachedSettings) return cachedSettings;

  loadEnvFiles();

  const appEnv = (process.env.APP_ENV || 'development').trim();
  const isProduction = appEnv.toLowerCase() === 'production';
  const secretKey =
    process.env.SECRET_KEY || 'dev-only-change-this-secret-key-before-production-32bytes';

  if (secretKey.length < 32) {
    throw new Error('SECRET_KEY must be at least 32 characters long.');
  }
  if (isProduction && secretKey.includes('dev-only-change-this')) {
    throw new Error('SECRET_KEY must be set to a strong random value in production.');
  }

  const corsOriginsRaw =
    process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173';
  const corsOriginList = corsOriginsRaw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  cachedSettings = {
    APP_NAME: process.env.APP_NAME || 'E-QR & OTP Authentication',
    APP_ENV: appEnv,
    DEBUG: parseBool(process.env.DEBUG, false),
    PORT: parseIntVal(process.env.PORT, 8000),

    DATABASE_URL:
      process.env.DATABASE_URL ||
      'postgresql://postgres:postgres@localhost:5432/qr_auth_db',

    SECRET_KEY: secretKey,

    FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:5173',
    CORS_ORIGINS: corsOriginsRaw,
    corsOriginList,

    SESSION_EXPIRE_HOURS: parseIntVal(process.env.SESSION_EXPIRE_HOURS, 24),
    PENDING_TX_EXPIRE_SECONDS: parseIntVal(process.env.PENDING_TX_EXPIRE_SECONDS, 600),
    COOKIE_SECURE: parseBool(process.env.COOKIE_SECURE, false),
    COOKIE_SAMESITE: (process.env.COOKIE_SAMESITE || 'lax').toLowerCase(),
    COOKIE_DOMAIN: process.env.COOKIE_DOMAIN || undefined,

    QR_EXPIRE_SECONDS: parseIntVal(process.env.QR_EXPIRE_SECONDS, 120),

    OTP_EXPIRE_SECONDS: parseIntVal(process.env.OTP_EXPIRE_SECONDS, 300),
    OTP_MAX_ATTEMPTS: parseIntVal(process.env.OTP_MAX_ATTEMPTS, 5),
    OTP_RESEND_COOLDOWN_SECONDS: parseIntVal(process.env.OTP_RESEND_COOLDOWN_SECONDS, 30),

    SMTP_HOST: (process.env.SMTP_HOST || '').trim(),
    SMTP_PORT: parseIntVal(process.env.SMTP_PORT, 587),
    SMTP_USERNAME: (process.env.SMTP_USERNAME || '').trim(),
    SMTP_PASSWORD: process.env.SMTP_PASSWORD || '',
    SMTP_FROM_EMAIL: (process.env.SMTP_FROM_EMAIL || 'no-reply@eqr-otp-auth.local').trim(),
    SMTP_USE_TLS: parseBool(process.env.SMTP_USE_TLS, true),
    EMAIL_DEV_MODE: parseBool(process.env.EMAIL_DEV_MODE, true),

    RATE_LIMIT_ENABLED: parseBool(process.env.RATE_LIMIT_ENABLED, true),
    isProduction,
  };

  return cachedSettings;
}

export function resetSettingsCache() {
  cachedSettings = null;
}
