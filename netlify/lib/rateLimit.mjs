// Bounded in-memory rate limiting for Netlify functions. Per-instance
// only (limits multiply across warm instances); the hard bounds here are
// about memory: the map never grows past maxKeys, and touching a key
// moves it to the newest end so an active attacker IP is not the first
// evicted (which would reset its limit).
export function checkRateLimit(hits, key, { limit, windowMs, nowMs = Date.now(), maxKeys = 10000 } = {}) {
  const recent = (hits.get(key) || []).filter((t) => nowMs - t < windowMs);
  hits.delete(key); // re-insert below = most-recently-used
  if (recent.length >= limit) {
    hits.set(key, recent);
    const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (nowMs - recent[0])) / 1000));
    return { allowed: false, retryAfterSeconds };
  }
  recent.push(nowMs);
  hits.set(key, recent);
  while (hits.size > maxKeys) hits.delete(hits.keys().next().value);
  return { allowed: true, retryAfterSeconds: 0 };
}
