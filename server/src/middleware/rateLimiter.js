'use strict';

/**
 * Sliding-window rate limiter.
 * Uses in-memory Map (suitable for single-process dev).
 * In production: swap the Map for Redis using ioredis ZADD/ZREMRANGEBYSCORE.
 *
 * Default: 20 req / 60 s per IP.
 * Admin routes: stricter 30 req / 60 s per IP.
 */

const windows = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [key, { timestamps, windowMs }] of windows) {
    const trimmed = timestamps.filter(t => t > now - windowMs);
    if (trimmed.length === 0) windows.delete(key);
    else windows.set(key, { timestamps: trimmed, windowMs });
  }
}, 300_000).unref();

function rateLimiter({ windowMs = 60_000, maxRequests = 20 } = {}) {
  return (req, res, next) => {
    const ip  = req.ip || req.connection?.remoteAddress || 'unknown';
    const now = Date.now();
    const key = `${ip}:${req.baseUrl}`;

    const entry = windows.get(key) || { timestamps: [], windowMs };
    const hits  = entry.timestamps.filter(t => t > now - windowMs);
    hits.push(now);
    windows.set(key, { timestamps: hits, windowMs });

    res.setHeader('X-RateLimit-Limit',     maxRequests);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, maxRequests - hits.length));
    res.setHeader('X-RateLimit-Reset',     Math.ceil((now + windowMs) / 1000));

    if (hits.length > maxRequests) {
      return res.status(429).json({ error: 'Too many requests — please slow down.' });
    }
    next();
  };
}

module.exports = rateLimiter;
