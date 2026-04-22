'use strict';

require('dotenv').config();

const express     = require('express');
const cors        = require('cors');
const jobsRouter  = require('./routes/jobs');
const appsRouter  = require('./routes/applications');
const adminRouter = require('./routes/admin');
const authRouter  = require('./routes/auth');

const app = express();

// ---------------------------------------------------------------------------
// Security: restrict CORS to known origins (BUG FIX: was fully open)
// ---------------------------------------------------------------------------
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000').split(',');
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
}));

app.use(express.json({ limit: '1mb' }));

// Request logger with request ID
app.use((req, _res, next) => {
  req.requestId = require('crypto').randomUUID().slice(0, 8);
  console.log(`[${req.requestId}] ${new Date().toISOString()}  ${req.method} ${req.path}`);
  next();
});

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
app.use('/auth',         authRouter);
app.use('/jobs',         jobsRouter);
app.use('/applications', appsRouter);
app.use('/admin',        adminRouter);

app.get('/health', (_req, res) => res.json({ status: 'ok', version: '3.0.0', time: new Date().toISOString() }));

// ---------------------------------------------------------------------------
// Global error handler
// ---------------------------------------------------------------------------
app.use((err, req, res, _next) => {
  const id = req.requestId || '?';
  console.error(`[${id}] ERROR:`, err.message);
  if (err.code === '23505') return res.status(409).json({ error: 'Duplicate record', detail: err.detail });
  if (err.message?.includes('CORS')) return res.status(403).json({ error: err.message });
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`[server] HirePipeline v3 running on http://localhost:${PORT}`);
  console.log(`[server] CORS allowed origins: ${allowedOrigins.join(', ')}`);
});

module.exports = app;
