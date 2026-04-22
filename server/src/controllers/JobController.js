'use strict';

const { pool, withTransaction } = require('../config/db');
const { checkAllDecays }        = require('../engine/DecayChecker');

// POST /jobs
async function createJob(req, res, next) {
  try {
    const { title, description, active_capacity, decay_window_hours } = req.body;
    const { rows: [job] } = await pool.query(
      `INSERT INTO jobs (title, description, active_capacity, base_capacity, decay_window)
       VALUES ($1, $2, $3, $3, make_interval(hours => $4)) RETURNING *`,
      [title, description || null, active_capacity, Number(decay_window_hours)]
    );
    res.status(201).json(job);
  } catch (err) { next(err); }
}

// GET /jobs
async function listJobs(req, res, next) {
  try {
    await withTransaction(checkAllDecays);
    const limit  = Math.min(parseInt(req.query.limit) || 20, 100);
    const offset = parseInt(req.query.offset) || 0;

    const { rows } = await pool.query(
      `SELECT j.*,
         COUNT(a.id) FILTER (WHERE a.status = 'ACTIVE')::int    AS active_count,
         COUNT(a.id) FILTER (WHERE a.status = 'WAITLIST')::int  AS waitlist_count,
         COUNT(a.id) FILTER (WHERE a.status = 'ACCEPTED')::int  AS accepted_count
       FROM jobs j LEFT JOIN applications a ON a.job_id = j.id
       GROUP BY j.id ORDER BY j.created_at DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    const { rows: [{ total }] } = await pool.query(`SELECT COUNT(*)::int AS total FROM jobs`);
    res.json({ jobs: rows, total, limit, offset });
  } catch (err) { next(err); }
}

// GET /jobs/:jobId
async function getJob(req, res, next) {
  try {
    const { rows } = await pool.query(`SELECT * FROM jobs WHERE id = $1`, [req.params.jobId]);
    if (!rows.length) return res.status(404).json({ error: 'Job not found' });
    res.json(rows[0]);
  } catch (err) { next(err); }
}

// PATCH /jobs/:jobId/status  (ADMIN only)
async function updateJobStatus(req, res, next) {
  try {
    const { status } = req.body;
    const now = status === 'CLOSED' ? 'NOW()' : 'NULL';
    const { rows } = await pool.query(
      `UPDATE jobs SET status = $1::job_status, closed_at = ${now} WHERE id = $2 RETURNING *`,
      [status, req.params.jobId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Job not found' });
    res.json(rows[0]);
  } catch (err) { next(err); }
}

// GET /jobs/:jobId/pipeline
async function getJobPipeline(req, res, next) {
  try {
    const { jobId } = req.params;
    const limit  = Math.min(parseInt(req.query.limit) || 50, 200);
    const offset = parseInt(req.query.offset) || 0;

    await withTransaction(c => require('../engine/DecayChecker').checkDecaysForJob(c, jobId));

    const { rows: active } = await pool.query(
      `SELECT id, candidate_name, candidate_email, status, stage, promoted_at, ack_deadline, decay_penalty
       FROM applications WHERE job_id = $1 AND status = 'ACTIVE' ORDER BY promoted_at ASC`,
      [jobId]
    );
    const { rows: waitlist } = await pool.query(
      `SELECT id, candidate_name, candidate_email, status, stage, queue_position, decay_penalty, applied_at
       FROM applications WHERE job_id = $1 AND status = 'WAITLIST'
       ORDER BY queue_position ASC, waitlist_seq ASC LIMIT $2 OFFSET $3`,
      [jobId, limit, offset]
    );
    const { rows: [{ waitlist_total }] } = await pool.query(
      `SELECT COUNT(*)::int AS waitlist_total FROM applications WHERE job_id = $1 AND status = 'WAITLIST'`, [jobId]
    );

    res.json({ job_id: jobId, active, waitlist, waitlist_total, limit, offset });
  } catch (err) { next(err); }
}

// GET /jobs/:jobId/analytics
async function getJobAnalytics(req, res, next) {
  try {
    const { jobId } = req.params;
    const { rows: [analytics] } = await pool.query(
      `SELECT
         COUNT(*)::int                                              AS total_applications,
         COUNT(*) FILTER (WHERE status = 'ACTIVE')::int            AS active,
         COUNT(*) FILTER (WHERE status = 'WAITLIST')::int          AS waitlisted,
         COUNT(*) FILTER (WHERE status = 'ACCEPTED')::int          AS accepted,
         COUNT(*) FILTER (WHERE status = 'REJECTED')::int          AS rejected,
         COUNT(*) FILTER (WHERE status = 'WITHDRAWN')::int         AS withdrawn,
         COUNT(*) FILTER (WHERE status = 'DECAYED')::int           AS decayed,
         ROUND(COUNT(*) FILTER (WHERE status IN ('REJECTED','WITHDRAWN','DECAYED'))
           * 100.0 / NULLIF(COUNT(*), 0), 2)                       AS dropoff_rate_pct
       FROM applications WHERE job_id = $1`,
      [jobId]
    );

    const { rows: [waitTime] } = await pool.query(
      `SELECT ROUND(AVG(EXTRACT(EPOCH FROM (p.occurred_at - w.occurred_at)) / 3600.0)::numeric, 2) AS avg_wait_hours
       FROM event_logs w
       JOIN event_logs p ON p.application_id = w.application_id AND p.event_type = 'PROMOTED_TO_ACTIVE'
       WHERE w.event_type = 'MOVED_TO_WAITLIST' AND w.job_id = $1`,
      [jobId]
    );

    // Stage breakdown
    const { rows: stages } = await pool.query(
      `SELECT stage, COUNT(*)::int AS count FROM applications WHERE job_id = $1 AND status = 'ACTIVE' GROUP BY stage`,
      [jobId]
    );

    res.json({ job_id: jobId, ...analytics, ...waitTime, stage_breakdown: stages });
  } catch (err) { next(err); }
}

// POST /jobs/:jobId/bulk-import  (ADMIN or RECRUITER)
async function bulkImport(req, res, next) {
  try {
    const { jobId } = req.params;
    const { candidates } = req.body;

    if (!Array.isArray(candidates) || candidates.length === 0) {
      return res.status(400).json({ error: '`candidates` must be a non-empty array.' });
    }

    const engine  = require('../engine/PipelineEngine');
    const results = [];

    await withTransaction(async (client) => {
      for (const candidate of candidates) {
        // BUG FIX: validate each candidate row before processing
        const email = (candidate.email || '').toLowerCase().trim();
        const name  = (candidate.name  || '').trim();
        if (!email || !name) {
          results.push({ email: email || '(missing)', status: 'SKIPPED', error: 'Missing email or name' });
          continue;
        }
        try {
          const app = await engine.applyForJob(client, jobId, email, name);
          results.push({ email, status: app.status, id: app.id });
        } catch (err) {
          if (err.code === '23505') {
            results.push({ email, status: 'DUPLICATE', error: 'Already applied' });
          } else if (err.status === 409) {
            results.push({ email, status: 'REJECTED', error: err.message });
          } else {
            throw err;
          }
        }
      }
    });

    res.status(201).json({ imported: results.length, results });
  } catch (err) { next(err); }
}

module.exports = { createJob, listJobs, getJob, getJobPipeline, getJobAnalytics, bulkImport, updateJobStatus };
