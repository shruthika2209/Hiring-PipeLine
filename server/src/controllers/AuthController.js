'use strict';

const bcrypt      = require('bcryptjs');
const { pool }    = require('../config/db');
const { signToken } = require('../middleware/auth');

// POST /auth/register
async function register(req, res, next) {
  try {
    const { email, password, name, role } = req.body;
    const password_hash = await bcrypt.hash(password, 12);

    const { rows: [user] } = await pool.query(
      `INSERT INTO users (email, password_hash, name, role) VALUES ($1, $2, $3, $4) RETURNING id, email, name, role, created_at`,
      [email, password_hash, name, role]
    );

    const token = signToken({ id: user.id, email: user.email, name: user.name, role: user.role });
    res.status(201).json({ user, token });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Email already registered' });
    next(err);
  }
}

// POST /auth/login
async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const { rows: [user] } = await pool.query(`SELECT * FROM users WHERE email = $1`, [email]);

    if (!user) return res.status(401).json({ error: 'Invalid email or password' });

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid email or password' });

    const token = signToken({ id: user.id, email: user.email, name: user.name, role: user.role });
    res.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role }, token });
  } catch (err) {
    next(err);
  }
}

// GET /auth/me
async function me(req, res, next) {
  try {
    const { rows: [user] } = await pool.query(
      `SELECT id, email, name, role, created_at FROM users WHERE id = $1`, [req.user.id]
    );
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
  } catch (err) { next(err); }
}

module.exports = { register, login, me };
