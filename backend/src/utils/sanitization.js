export function sanitizeText(value, maxLength = 255) {
  const cleaned = String(value ?? '')
    .trim()
    .replace(/[\x00-\x1f\x7f]/g, '')
    .slice(0, maxLength);
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

export function validateAndNormalizePhone(phone) {
  const cleaned = String(phone ?? '').trim().replace(/[\s\-().]/g, '');
  if (!/^\+?\d{7,15}$/.test(cleaned)) {
    return {
      valid: false,
      value: 'Mobile number must contain 7 to 15 digits (optional leading +).',
    };
  }
  return { valid: true, value: cleaned };
}

export function maskEmail(email) {
  if (!email || !email.includes('@')) return '***';
  const atIdx = email.indexOf('@');
  const local = email.slice(0, atIdx);
  const domain = email.slice(atIdx + 1);
  let maskedLocal;
  if (local.length <= 2) {
    maskedLocal = `${local[0] || ''}*`;
  } else {
    maskedLocal = `${local[0]}${'*'.repeat(Math.min(4, local.length - 2))}${local[local.length - 1]}`;
  }
  return `${maskedLocal}@${domain}`;
}

export function extractClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    const first = Array.isArray(forwarded) ? forwarded[0] : String(forwarded).split(',')[0];
    return first.trim().slice(0, 64);
  }
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return String(ip).replace(/^::ffff:/, '').slice(0, 64);
}

export function extractUserAgent(req) {
  const ua = req.headers['user-agent'] || 'unknown';
  return sanitizeText(String(ua), 500);
}

export function ensureUtc(val) {
  if (!val) return null;
  if (val instanceof Date) return val;
  let str = String(val).trim();
  // Normalize SQLite/SQLAlchemy format 'YYYY-MM-DD HH:MM:SS.ffffff' to UTC ISO
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(str)) {
    str = str.replace(' ', 'T');
  }
  if (!/[zZ]$|[+-]\d{2}:?\d{2}$/.test(str)) {
    str = `${str}Z`;
  }
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toIsoUtc(val) {
  const d = ensureUtc(val);
  return d ? d.toISOString() : null;
}

export function toBool(val) {
  return Boolean(val === true || val === 1 || val === '1' || val === 'true');
}
