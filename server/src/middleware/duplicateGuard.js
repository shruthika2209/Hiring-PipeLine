'use strict';

const { pool } = require('../config/db');

async function duplicateGuard(req, res, next) {
  const { jobId } = req.params;
  const { candidate_email } = req.body;
  if (!candidate_email) return next();
  try {
    const { rows } = await pool.query(
      `SELECT id, status FROM applications WHERE job_id = $1 AND candidate_email = $2 LIMIT 1`,
      [jobId, candidate_email.toLowerCase().trim()]
    );
    if (rows.length) {
      return res.status(409).json({
        error: 'Duplicate application',
        message: `${candidate_email} has already applied to this job.`,
        existing: { id: rows[0].id, status: rows[0].status },
      });
    }
    next();
  } catch (err) { next(err); }
}

module.exports = duplicateGuard;
