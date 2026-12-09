const INDIA_TIMEZONE = 'Asia/Kolkata';

const indiaDateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: INDIA_TIMEZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const indiaDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: INDIA_TIMEZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/**
 * Parse an API timestamp as UTC even if a naive ISO string without a timezone suffix is received.
 */
export function parseUtcTimestamp(value: string): Date {
  const trimmed = value.trim();
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed);
  return new Date(hasZone ? trimmed : `${trimmed}Z`);
}

/**
 * Format an ISO timestamp in India Standard Time (Asia/Kolkata).
 */
export function formatIndiaDateTime(value?: string | null): string {
  if (!value) return '-';
  const date = parseUtcTimestamp(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${indiaDateTimeFormatter.format(date)} IST`;
}

/**
 * Format an ISO timestamp's calendar date in India Standard Time (Asia/Kolkata).
 */
export function formatIndiaDate(value?: string | null): string {
  if (!value) return '-';
  const date = parseUtcTimestamp(value);
  if (Number.isNaN(date.getTime())) return value;
  return indiaDateFormatter.format(date);
}
