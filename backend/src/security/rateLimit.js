class SlidingWindowRateLimiter {
  constructor() {
    this.buckets = new Map();
  }

  check(key, maxRequests, windowSeconds) {
    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    const cutoff = now - windowMs;

    let timestamps = this.buckets.get(key);
    if (!timestamps) {
      timestamps = [];
      this.buckets.set(key, timestamps);
    }

    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }

    if (timestamps.length >= maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((timestamps[0] + windowMs - now) / 1000));
      return { allowed: false, retryAfter };
    }

    timestamps.push(now);
    return { allowed: true, retryAfter: 0 };
  }

  reset() {
    this.buckets.clear();
  }
}

export const rateLimiter = new SlidingWindowRateLimiter();
