// The visitor's real address. When Neevora is shared through a tunnel
// (Cloudflare), every request arrives from this computer itself, so the
// tunnel's "CF-Connecting-IP" header tells us who the visitor really is.
// Only trusted for requests coming from this computer (the tunnel).
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function clientIp(req) {
  const direct = req.socket.remoteAddress || '';
  if (LOCAL.has(direct)) {
    const viaTunnel = req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (viaTunnel) return viaTunnel;
  }
  return direct;
}

// Simple "at most N per window" limiter, per visitor.
export function limiter(max, windowMs) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return true;
  };
}
