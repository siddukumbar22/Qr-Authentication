import crypto from 'node:crypto';
import { promisify } from 'node:util';

const argon2Async = promisify(crypto.argon2);

const TIME_COST = 3;
const MEMORY_COST = 65536;
const PARALLELISM = 4;
const HASH_LEN = 32;
const SALT_LEN = 16;

function encodeB64NoPad(buf) {
  return buf.toString('base64').replace(/=+$/, '');
}

export async function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(SALT_LEN);
  const derived = await argon2Async('argon2id', {
    message: plainPassword,
    nonce: salt,
    memory: MEMORY_COST,
    passes: TIME_COST,
    parallelism: PARALLELISM,
    tagLength: HASH_LEN,
  });
  return `$argon2id$v=19$m=${MEMORY_COST},t=${TIME_COST},p=${PARALLELISM}$${encodeB64NoPad(salt)}$${encodeB64NoPad(derived)}`;
}

export async function verifyPassword(plainPassword, passwordHash) {
  try {
    if (!passwordHash || typeof passwordHash !== 'string') return false;
    const parts = passwordHash.split('$');
    // Expected: ['', 'argon2id', 'v=19', 'm=65536,t=3,p=4', saltB64, hashB64]
    if (parts.length !== 6) return false;

    const variant = parts[1];
    if (!['argon2id', 'argon2i', 'argon2d'].includes(variant)) return false;

    const paramPairs = Object.fromEntries(
      parts[3].split(',').map((kv) => {
        const [k, v] = kv.split('=');
        return [k, Number.parseInt(v, 10)];
      }),
    );

    const memory = paramPairs.m;
    const passes = paramPairs.t;
    const parallelism = paramPairs.p;
    if (!memory || !passes || !parallelism) return false;

    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (salt.length === 0 || expected.length === 0) return false;

    const derived = await argon2Async(variant, {
      message: plainPassword,
      nonce: salt,
      memory,
      passes,
      parallelism,
      tagLength: expected.length,
    });

    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function needsRehash(passwordHash) {
  try {
    if (!passwordHash || typeof passwordHash !== 'string') return false;
    const parts = passwordHash.split('$');
    if (parts.length !== 6 || parts[1] !== 'argon2id') return false;
    return parts[3] !== `m=${MEMORY_COST},t=${TIME_COST},p=${PARALLELISM}`;
  } catch {
    return false;
  }
}

export function validatePasswordStrength(password) {
  if (password.length < 8) {
    return { valid: false, error: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, error: 'Password must not exceed 128 characters.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, error: 'Password must contain at least one uppercase letter.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, error: 'Password must contain at least one lowercase letter.' };
  }
  if (!/\d/.test(password)) {
    return { valid: false, error: 'Password must contain at least one number.' };
  }
  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password)) {
    return { valid: false, error: 'Password must contain at least one special character.' };
  }
  return { valid: true, error: '' };
}
