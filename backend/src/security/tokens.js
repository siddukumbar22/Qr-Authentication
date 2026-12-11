import crypto from 'node:crypto';
import { getSettings } from '../config/env.js';

export function newUuid() {
  return crypto.randomUUID();
}

export function generateOpaqueToken(prefix = '', nbytes = 32) {
  const raw = crypto.randomBytes(nbytes).toString('base64url');
  return prefix ? `${prefix}${raw}` : raw;
}

export function generateSixDigitOtp() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hmacDigest(value, purpose) {
  const settings = getSettings();
  return crypto
    .createHmac('sha256', Buffer.from(settings.SECRET_KEY, 'utf8'))
    .update(`${purpose}:${value}`, 'utf8')
    .digest('hex');
}

export function safeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashQrChallenge(challengeToken) {
  return hmacDigest(challengeToken, 'qr-challenge');
}

export function hashSessionToken(sessionToken) {
  return hmacDigest(sessionToken, 'user-session');
}

export function createOtpVerifier(otpCode, challengeId, userId) {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = hmacDigest(`${salt}:${userId}:${challengeId}:${otpCode}`, 'otp-verifier');
  return `${salt}$${digest}`;
}

export function verifyOtpVerifier(otpCode, challengeId, userId, storedVerifier) {
  if (!storedVerifier || !storedVerifier.includes('$')) return false;
  const idx = storedVerifier.indexOf('$');
  const salt = storedVerifier.slice(0, idx);
  const expectedDigest = storedVerifier.slice(idx + 1);
  const candidateDigest = hmacDigest(`${salt}:${userId}:${challengeId}:${otpCode}`, 'otp-verifier');
  return safeEqualStrings(candidateDigest, expectedDigest);
}

export function signPendingTransaction(payload, ttlSeconds) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = { ...payload, exp };
  const sortedBody = Object.keys(body)
    .sort()
    .reduce((acc, key) => {
      acc[key] = body[key];
      return acc;
    }, {});
  const bodyB64 = Buffer.from(JSON.stringify(sortedBody), 'utf8').toString('base64url');
  const sig = hmacDigest(bodyB64, 'pending-tx');
  return `${bodyB64}.${sig}`;
}

export function verifyPendingTransaction(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const idx = token.indexOf('.');
  const bodyB64 = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expectedSig = hmacDigest(bodyB64, 'pending-tx');
  if (!safeEqualStrings(sig, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8'));
    const nowTs = Math.floor(Date.now() / 1000);
    if (Number(payload?.exp || 0) < nowTs) return null;
    return payload;
  } catch {
    return null;
  }
}
