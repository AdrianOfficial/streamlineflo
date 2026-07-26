/**
 * Small in-memory rate limiter. Generation calls cost money at the provider,
 * so an unattended tab or a stuck retry loop shouldn't be able to spend freely.
 * Per-process only — put a real limiter in front if this is deployed behind
 * multiple instances.
 */
export function createRateLimiter({ limit = 20, windowMs = 60_000 } = {}) {
  const hits = new Map();

  return function check(key) {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);

    if (recent.length >= limit) {
      hits.set(key, recent);
      const retryAfter = Math.ceil((windowMs - (now - recent[0])) / 1000);
      return { allowed: false, retryAfter };
    }

    recent.push(now);
    hits.set(key, recent);

    // Opportunistic cleanup so idle clients don't accumulate forever.
    if (hits.size > 1000) {
      for (const [k, times] of hits) {
        if (times.every((t) => now - t >= windowMs)) hits.delete(k);
      }
    }

    return { allowed: true };
  };
}
