'use strict';

const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-production';

/**
 * JWT authentication middleware.
 * Usage: router.use(authenticate())             — any authenticated user
 *        router.use(authenticate(['ADMIN']))     — ADMIN only
 *        router.use(authenticate(['ADMIN','RECRUITER'])) — ADMIN or RECRUITER
 */
function authenticate(roles = []) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized: missing token' });
    }
    const token = authHeader.slice(7);
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      req.user = decoded;
      if (roles.length && !roles.includes(decoded.role)) {
        return res.status(403).json({ error: `Forbidden: requires role ${roles.join(' or ')}` });
      }
      next();
    } catch (err) {
      return res.status(401).json({ error: 'Unauthorized: invalid or expired token' });
    }
  };
}

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '8h' });
}

module.exports = { authenticate, signToken };
