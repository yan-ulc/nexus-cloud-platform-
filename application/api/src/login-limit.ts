import type { RequestHandler } from 'express';

// Bounded in-memory limiter for the single-process lab.
export function loginLimit(windowMs = 60_000, limit = 10): RequestHandler {
  const clients = new Map<string, { count: number; until: number }>();
  return (req, res, next) => {
    const now = Date.now();
    for (const [key, entry] of clients) if (entry.until <= now) clients.delete(key);
    const key = req.ip ?? 'unknown';
    let entry = clients.get(key);
    if (!entry) {
      if (clients.size >= 10000) {
        res.status(429).json({ code: 'RATE_LIMITED', message: 'Try again later', requestId: res.getHeader('x-request-id') });
        return;
      }
      entry = { count: 0, until: now + windowMs };
      clients.set(key, entry);
    }
    entry.count++;
    if (entry.count > limit) {
      res.setHeader('Retry-After', Math.ceil((entry.until - now) / 1000));
      res.status(429).json({ code: 'RATE_LIMITED', message: 'Try again later', requestId: res.getHeader('x-request-id') });
      return;
    }
    next();
  };
}
